const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

// Cấu hình Bitcoin Core RPC
const RPC_CONFIG = {
    host: 'localhost',
    port: 18443, // Port mặc định cho regtest
    username: 'pcanh', // Thay đổi theo cấu hình của bạn
    password: '1234', // Thay đổi theo cấu hình của bạn
    protocol: 'http' 
};

/**
 * Gửi RPC request đến Bitcoin Core
 * @param {string} method - Phương thức RPC
 * @param {Array} params - Tham số cho phương thức
 * @returns {Promise} Promise chứa kết quả RPC
 */
function rpcRequest(method, params = []) {
    return new Promise((resolve, reject) => {
        const requestData = JSON.stringify({
            jsonrpc: '2.0',
            id: 'check_utxo',
            method: method,
            params: params
        });

        const auth = Buffer.from(`${RPC_CONFIG.username}:${RPC_CONFIG.password}`).toString('base64');
        
        const options = {
            hostname: RPC_CONFIG.host,
            port: RPC_CONFIG.port,
            path: '/',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(requestData),
                'Authorization': `Basic ${auth}`
            }
        };

        const client = RPC_CONFIG.protocol === 'https' ? https : http;
        
        const req = client.request(options, (res) => {
            let data = '';
            
            res.on('data', (chunk) => {
                data += chunk;
            });
            
            res.on('end', () => {
                try {
                    const response = JSON.parse(data);
                    if (response.error) {
                        reject(new Error(`RPC Error: ${response.error.message}`));
                    } else {
                        resolve(response.result);
                    }
                } catch (error) {
                    reject(new Error(`JSON Parse Error: ${error.message}`));
                }
            });
        });

        req.on('error', (error) => {
            reject(new Error(`Request Error: ${error.message}`));
        });

        req.write(requestData);
        req.end();
    });
}

/**
 * Tải thông tin ví từ file JSON
 * @param {string} filename - Tên file ví
 * @returns {Object} Thông tin ví
 */
function loadWallet(filename) {
    const filePath = path.join(__dirname, 'wallets', filename);
    
    if (!fs.existsSync(filePath)) {
        throw new Error(`File ví không tồn tại: ${filePath}`);
    }
    
    const walletData = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(walletData);
}

/**
 * Tạo các descriptor cho scantxoutset
 * @param {Object} addresses - Đối tượng chứa các địa chỉ
 * @returns {Array} Mảng các descriptor
 */
function createDescriptors(addresses) {
    const descriptors = [];
    
    // P2PKH (Legacy)
    if (addresses.p2pkh) {
        descriptors.push(`addr(${addresses.p2pkh})`);
    }
    
    // P2WPKH (Native SegWit)
    if (addresses.p2wpkh) {
        descriptors.push(`addr(${addresses.p2wpkh})`);
    }
    
    // P2SH-P2WPKH (Nested SegWit)
    if (addresses.p2sh_p2wpkh) {
        descriptors.push(`addr(${addresses.p2sh_p2wpkh})`);
    }
    
    return descriptors;
}

/**
 * Xác định địa chỉ từ UTXO
 * @param {Object} utxo - UTXO object
 * @returns {Object} Thông tin địa chỉ và nguồn
 */
async function getAddressFromUTXO(utxo) {
    let address = 'N/A';
    let addressSource = '';
    let scriptType = 'undefined';
    
    // scantxoutset trả về scriptPubKey dưới dạng string hex, không phải object
    // Cần lấy thông tin từ transaction để có scriptPubKey đầy đủ
    try {
        const txInfo = await rpcRequest('getrawtransaction', [utxo.txid, true]);
        
        if (txInfo.vout && txInfo.vout[utxo.vout] && txInfo.vout[utxo.vout].scriptPubKey) {
            const outputScript = txInfo.vout[utxo.vout].scriptPubKey;
            
            // Lấy script type
            scriptType = outputScript.type || 'undefined';
            
            // Thử lấy từ scriptPubKey.address
            if (outputScript.address) {
                address = outputScript.address;
                addressSource = '(từ transaction output)';
                return { address, addressSource, scriptType };
            }
            
            // Thử lấy từ scriptPubKey.addresses
            if (outputScript.addresses && outputScript.addresses.length > 0) {
                address = outputScript.addresses[0];
                addressSource = '(từ transaction output)';
                return { address, addressSource, scriptType };
            }
            
            // Kiểm tra xem có phải coinbase không
            if (txInfo.vin && txInfo.vin.length > 0 && txInfo.vin[0].coinbase) {
                addressSource = '(Coinbase transaction - Mining reward)';
            }
        }
        
    } catch (txError) {
        addressSource = '(Không thể lấy thông tin transaction)';
    }
    
    // Thử decode từ scriptPubKey hex (từ scantxoutset) nếu không lấy được từ transaction
    if (address === 'N/A' && typeof utxo.scriptPubKey === 'string') {
        try {
            const decodedScript = await rpcRequest('decodescript', [utxo.scriptPubKey]);
            
            if (decodedScript.address) {
                address = decodedScript.address;
                addressSource = '(decoded từ scantxoutset hex)';
            } else if (decodedScript.addresses && decodedScript.addresses.length > 0) {
                address = decodedScript.addresses[0];
                addressSource = '(decoded từ scantxoutset hex)';
            }
            
            if (decodedScript.type) {
                scriptType = decodedScript.type;
            }
        } catch (decodeError) {
            // Không thể decode
        }
    }
    
    return { address, addressSource, scriptType };
}

/**
 * Định dạng số tiền Bitcoin
 * @param {number} amount - Số tiền tính bằng BTC
 * @returns {string} Số tiền được định dạng
 */
function formatBTC(amount) {
    return `${amount.toFixed(8)} BTC`;
}

/**
 * Định dạng số tiền Satoshi
 * @param {number} amount - Số tiền tính bằng BTC
 * @returns {string} Số tiền được định dạng theo satoshi
 */
function formatSatoshi(amount) {
    return `${Math.round(amount * 100000000)} sats`;
}

/**
 * Quét UTXO cho ví
 * @param {string} walletFile - Tên file ví (ví dụ: 'pch.json')
 */
async function scanUTXO(walletFile) {
    try {
        console.log('🔍 Bitcoin UTXO Scanner');
        console.log('========================\n');
        
        // Tải thông tin ví
        console.log(`📂 Đang tải ví từ: ${walletFile}`);
        const wallet = loadWallet(walletFile);
        console.log(`✅ Ví "${wallet.name}" đã được tải thành công!\n`);
        
        // Hiển thị thông tin ví
        console.log('📋 Thông tin ví:');
        console.log(`  Tên: ${wallet.name}`);
        console.log(`  Mạng: ${wallet.network}`);
        console.log(`  Được tạo: ${wallet.createdAt}\n`);
        
        // Hiển thị các địa chỉ
        console.log('🏠 Các địa chỉ trong ví:');
        console.log(`  P2PKH (Legacy):       ${wallet.addresses.p2pkh}`);
        console.log(`  P2WPKH (SegWit):      ${wallet.addresses.p2wpkh}`);
        console.log(`  P2SH-P2WPKH (Nested): ${wallet.addresses.p2sh_p2wpkh}\n`);
        
        // Tạo descriptors
        const descriptors = createDescriptors(wallet.addresses);
        console.log('🔧 Descriptors được tạo:');
        descriptors.forEach((desc, index) => {
            console.log(`  ${index + 1}. ${desc}`);
        });
        console.log();
        
        // Thực hiện scan UTXO
        console.log('🔍 Đang quét UTXO...');
        const startTime = Date.now();
        
        const result = await rpcRequest('scantxoutset', ['start', descriptors]);
        
        const endTime = Date.now();
        const scanTime = (endTime - startTime) / 1000;
        
        console.log(`✅ Quét hoàn thành trong ${scanTime.toFixed(2)} giây\n`);
        
        // Hiển thị kết quả
        console.log('📊 Kết quả quét UTXO:');
        console.log(`  Tổng số UTXO: ${result.unspents.length}`);
        console.log(`  Tổng giá trị: ${formatBTC(result.total_amount)} (${formatSatoshi(result.total_amount)})`);
        console.log(`  Số blocks đã quét: ${result.searched_items || 'N/A'}\n`);
        
        if (result.unspents.length > 0) {
            console.log('💰 Chi tiết UTXO:');
            console.log('─'.repeat(80));
            
            for (let index = 0; index < result.unspents.length; index++) {
                const utxo = result.unspents[index];
                
                // Lấy địa chỉ bằng hàm helper
                const { address, addressSource, scriptType } = await getAddressFromUTXO(utxo);
                
                console.log(`${index + 1}. TXID: ${utxo.txid}`);
                console.log(`   Vout: ${utxo.vout}`);
                console.log(`   Địa chỉ: ${address} ${addressSource}`);
                console.log(`   Giá trị: ${formatBTC(utxo.amount)} (${formatSatoshi(utxo.amount)})`);
                console.log(`   Confirmations: ${utxo.height ? 'Confirmed' : 'Unconfirmed'}`);
                console.log(`   Script Type: ${scriptType}`);
                console.log(`   Script Hex: ${typeof utxo.scriptPubKey === 'string' ? utxo.scriptPubKey.substring(0, 20) + '...' : 'N/A'}`);
                console.log('─'.repeat(40));
            }
        } else {
            console.log('❌ Không tìm thấy UTXO nào cho ví này.');
            console.log('💡 Hãy đảm bảo rằng:');
            console.log('   - Bitcoin Core đang chạy ở chế độ regtest');
            console.log('   - Các địa chỉ đã nhận được một số giao dịch');
            console.log('   - Cấu hình RPC đúng');
        }
        
    } catch (error) {
        console.error(`❌ Lỗi: ${error.message}`);
        
        if (error.message.includes('ECONNREFUSED')) {
            console.log('\n💡 Gợi ý khắc phục:');
            console.log('   - Kiểm tra Bitcoin Core có đang chạy không');
            console.log('   - Kiểm tra cấu hình RPC (host, port, username, password)');
            console.log('   - Đảm bảo rằng regtest đang được sử dụng');
        }
    }
}

// Chạy trực tiếp khi file được thực thi
if (require.main === module) {
    // Lấy tên file ví từ command line hoặc sử dụng mặc định
    const walletFile = process.argv[2] || 'pch.json';
    
    console.log('⚠️  Lưu ý: Hãy cập nhật cấu hình RPC trong file này trước khi chạy!');
    console.log(`   Host: ${RPC_CONFIG.host}`);
    console.log(`   Port: ${RPC_CONFIG.port}`);
    console.log(`   Username: ${RPC_CONFIG.username}`);
    console.log(`   Password: ${RPC_CONFIG.password}\n`);
    
    scanUTXO(walletFile);
}

module.exports = {
    scanUTXO,
    rpcRequest,
    loadWallet,
    createDescriptors,
    getAddressFromUTXO
};