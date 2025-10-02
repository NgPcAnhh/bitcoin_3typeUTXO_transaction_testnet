const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');

// Import từ check_utxo.js
const { rpcRequest, loadWallet, createDescriptors, getAddressFromUTXO } = require('./check_utxo');

// Cấu hình Bitcoin Core RPC (sử dụng chung với check_utxo.js)
const RPC_CONFIG = {
    host: 'localhost',
    port: 18443, // Port mặc định cho regtest
    username: 'pcanh', // Thay đổi theo cấu hình của bạn
    password: '1234', // Thay đổi theo cấu hình của bạn
    protocol: 'http' // hoặc 'https' nếu bạn sử dụng SSL
};

// Ước lượng kích thước input theo loại địa chỉ (bytes)
const INPUT_SIZES = {
    'pubkeyhash': 148,           // P2PKH Legacy
    'witness_v0_keyhash': 68,    // P2WPKH Native SegWit  
    'p2pkh': 148,                // Alias cho pubkeyhash
    'p2wpkh': 68                 // Alias cho witness_v0_keyhash
};

// Kích thước cố định của transaction (bytes)
const TX_OVERHEAD = 10;  // Version + locktime + input/output counts
const OUTPUT_SIZE = 34;  // P2PKH output size

/**
 * Lấy danh sách UTXO với thông tin đầy đủ
 * @param {Object} wallet - Thông tin ví
 * @returns {Array} Danh sách UTXO với thông tin bổ sung
 */
async function getUTXOsWithDetails(wallet) {
    console.log('🔍 Bước 1: Lấy danh sách UTXO...');
    
    // Tạo descriptors và quét UTXO
    const descriptors = createDescriptors(wallet.addresses);
    const scanResult = await rpcRequest('scantxoutset', ['start', descriptors]);
    
    console.log(`✅ Tìm thấy ${scanResult.unspents.length} UTXO\n`);
    
    if (scanResult.unspents.length === 0) {
        throw new Error('Không tìm thấy UTXO nào');
    }
    
    console.log('🔍 Bước 2: Bổ sung thông tin địa chỉ cho từng UTXO...');
    
    // Bổ sung thông tin địa chỉ cho từng UTXO
    const utxosWithDetails = [];
    for (const utxo of scanResult.unspents) {
        // Sử dụng hàm getAddressFromUTXO từ check_utxo.js để lấy thông tin đầy đủ
        const { address, addressSource, scriptType } = await getAddressFromUTXO(utxo);
        
        // Xác định kích thước input dựa trên script type
        const inputSize = INPUT_SIZES[scriptType] || INPUT_SIZES['pubkeyhash']; // mặc định P2PKH
        
        const utxoDetail = {
            txid: utxo.txid,
            vout: utxo.vout,
            amount: utxo.amount,
            address: address,
            scriptType: scriptType,
            addressType: scriptType, // Giữ tương thích với code cũ
            inputSize: inputSize,
            confirmations: utxo.height ? 'confirmed' : 'unconfirmed',
            addressSource: addressSource
        };
        
        utxosWithDetails.push(utxoDetail);
        console.log(`  ✓ ${utxo.txid}:${utxo.vout} - ${address} (${scriptType}, ${inputSize} bytes)`);
    }
    
    console.log(`✅ Đã bổ sung thông tin cho ${utxosWithDetails.length} UTXO\n`);
    return utxosWithDetails;
}

/**
 * Coin selection - chọn ít UTXO nhất để đủ số tiền
 * @param {Array} utxos - Danh sách UTXO
 * @param {number} targetAmount - Số tiền cần gửi (BTC)
 * @param {number} feeRate - Fee rate (sat/byte)
 * @returns {Object} Kết quả coin selection
 */
function coinSelection(utxos, targetAmount, feeRate = 1) {
    console.log('🔍 Bước 3: Thực hiện coin selection...');
    console.log(`  Số tiền cần: ${targetAmount} BTC`);
    console.log(`  Fee rate: ${feeRate} sat/byte`);
    
    // Lọc UTXO có thể sử dụng (chỉ P2PKH và P2WPKH)
    const usableUTXOs = utxos.filter(utxo => {
        const scriptType = utxo.scriptType;
        return scriptType === 'pubkeyhash' || scriptType === 'witness_v0_keyhash';
    });
    
    if (usableUTXOs.length === 0) {
        throw new Error('Không có UTXO nào có thể sử dụng');
    }
    
    console.log(`  📋 Có ${usableUTXOs.length}/${utxos.length} UTXO có thể sử dụng`);
    
    // Ưu tiên UTXO theo thứ tự: P2WPKH > P2PKH
    const priorityOrder = ['witness_v0_keyhash', 'pubkeyhash'];
    
    // Sắp xếp UTXO theo priority và giá trị
    const sortedUTXOs = [...usableUTXOs].sort((a, b) => {
        const aPriority = priorityOrder.indexOf(a.scriptType);
        const bPriority = priorityOrder.indexOf(b.scriptType);
        
        // Nếu cùng priority, sắp xếp theo giá trị giảm dần
        if (aPriority === bPriority) {
            return b.amount - a.amount;
        }
        // Ưu tiên type có priority thấp hơn (tốt hơn)
        return aPriority - bPriority;
    });
    
    console.log('  📋 UTXO đã sắp xếp theo độ ưu tiên:');
    sortedUTXOs.forEach((utxo, index) => {
        console.log(`    ${index + 1}. ${utxo.scriptType} - ${utxo.amount.toFixed(8)} BTC`);
    });
    
    let selectedUTXOs = [];
    let totalAmount = 0;
    let totalInputSize = 0;
    
    // Thử chọn từng UTXO cho đến khi đủ
    for (const utxo of sortedUTXOs) {
        selectedUTXOs.push(utxo);
        totalAmount += utxo.amount;
        totalInputSize += utxo.inputSize;
        
        // Ước lượng fee dựa trên kích thước transaction
        const txSize = TX_OVERHEAD + totalInputSize + OUTPUT_SIZE * 2; // 2 outputs (recipient + change)
        const estimatedFee = (txSize * feeRate) / 100000000; // Convert sat to BTC
        
        const totalNeeded = targetAmount + estimatedFee;
        
        if (totalAmount >= totalNeeded) {
            console.log(`✅ Đã chọn ${selectedUTXOs.length} UTXO`);
            console.log(`  Tổng input: ${totalAmount.toFixed(8)} BTC`);
            console.log(`  Ước lượng fee: ${estimatedFee.toFixed(8)} BTC`);
            console.log(`  Change: ${(totalAmount - totalNeeded).toFixed(8)} BTC\n`);
            
            return {
                selectedUTXOs,
                totalAmount,
                estimatedFee,
                txSize,
                changeAmount: totalAmount - totalNeeded
            };
        }
    }
    
    throw new Error(`Không đủ số dư. Cần: ${targetAmount} BTC, Có: ${totalAmount.toFixed(8)} BTC`);
}

/**
 * Tạo và ký raw transaction
 * @param {Array} inputs - Danh sách input
 * @param {string} toAddress - Địa chỉ nhận
 * @param {number} amount - Số tiền gửi
 * @param {string} changeAddress - Địa chỉ nhận tiền thừa
 * @param {number} changeAmount - Số tiền thừa
 * @param {string} privateKey - Private key WIF để ký transaction
 * @param {Object} wallet - Thông tin ví đầy đủ
 * @returns {Object} Thông tin transaction đã ký
 */
async function createAndSignTransaction(inputs, toAddress, amount, changeAddress, changeAmount, privateKey, wallet) {
    console.log('🔍 Bước 4: Tạo và ký raw transaction...');
    
    // Chuẩn bị inputs cho createrawtransaction
    const txInputs = inputs.map(input => ({
        txid: input.txid,
        vout: input.vout
    }));
    
    // Chuẩn bị outputs
    const outputs = {
        [toAddress]: parseFloat(amount.toFixed(8))
    };
    
    // Thêm change output nếu có
    if (changeAmount > 0.00001) { // Ignore dust
        outputs[changeAddress] = parseFloat(changeAmount.toFixed(8));
    }
    
    console.log('  📝 Inputs:');
    txInputs.forEach((input, index) => {
        console.log(`    ${index + 1}. ${input.txid}:${input.vout}`);
    });
    
    console.log('  📝 Outputs:');
    Object.entries(outputs).forEach(([addr, amt]) => {
        console.log(`    ${addr}: ${amt} BTC`);
    });
    
    // Tạo raw transaction
    const rawTx = await rpcRequest('createrawtransaction', [txInputs, outputs]);
    console.log(`  ✅ Raw transaction tạo thành công`);
    
    // Chuẩn bị thông tin để ký cho từng input
    const prevTxs = [];
    for (const input of inputs) {
        // Lấy thông tin transaction để có scriptPubKey
        try {
            const txInfo = await rpcRequest('getrawtransaction', [input.txid, true]);
            const prevOut = txInfo.vout[input.vout];
            
            // Thêm thông tin cho signing
            prevTxs.push({
                txid: input.txid,
                vout: input.vout,
                scriptPubKey: prevOut.scriptPubKey.hex,
                amount: prevOut.value
            });
            
            console.log(`  📋 Input ${input.vout}: ${input.scriptType} - ${prevOut.value} BTC`);
        } catch (error) {
            console.warn(`  ⚠️  Không thể lấy thông tin cho input ${input.txid}:${input.vout}`);
            throw error;
        }
    }
    
    // Ký transaction với private key và thông tin previous transactions
    const signedResult = await rpcRequest('signrawtransactionwithkey', [rawTx, [privateKey], prevTxs]);
    
    if (!signedResult.complete) {
        console.error('  ❌ Chi tiết lỗi signing:', JSON.stringify(signedResult.errors, null, 2));
        throw new Error('Không thể ký transaction: ' + JSON.stringify(signedResult.errors));
    }
    
    console.log(`  ✅ Transaction đã được ký thành công\n`);
    
    return {
        rawTx,
        signedTx: signedResult.hex,
        inputs: txInputs,
        outputs
    };
}

/**
 * Gửi transaction lên mạng
 * @param {string} signedTx - Signed raw transaction
 * @returns {string} Transaction ID
 */
async function broadcastTransaction(signedTx) {
    console.log('🔍 Bước 5: Gửi transaction lên mạng...');
    
    const txid = await rpcRequest('sendrawtransaction', [signedTx]);
    console.log(`✅ Transaction đã được gửi thành công!`);
    console.log(`  TXID: ${txid}\n`);
    
    return txid;
}

/**
 * Chức năng chính: Gửi Bitcoin transaction
 * @param {string} walletFile - File ví
 * @param {string} toAddress - Địa chỉ nhận
 * @param {number} amount - Số tiền gửi (BTC)
 * @param {number} feeRate - Fee rate (sat/byte)
 */
async function sendTransaction(walletFile, toAddress, amount, feeRate = 1) {
    try {
        console.log('🚀 Bitcoin Transaction Builder');
        console.log('==============================\n');
        
        // Load wallet
        const wallet = loadWallet(walletFile);
        console.log(`📂 Sử dụng ví: ${wallet.name}\n`);
        
        // Bước 1 & 2: Lấy UTXO và bổ sung thông tin
        const utxos = await getUTXOsWithDetails(wallet);
        
        // Bước 3: Coin selection
        const selection = coinSelection(utxos, amount, feeRate);
        
        // Chọn địa chỉ change (sử dụng địa chỉ P2WPKH làm mặc định)
        const changeAddress = wallet.addresses.p2wpkh;
        
        // Bước 4: Tạo và ký transaction
        const txInfo = await createAndSignTransaction(
            selection.selectedUTXOs,
            toAddress,
            amount,
            changeAddress,
            selection.changeAmount,
            wallet.privateKey,  // Truyền private key từ ví
            wallet             // Truyền thông tin ví đầy đủ
        );
        
        // Bước 5: Gửi transaction
        const txid = await broadcastTransaction(txInfo.signedTx);
        
        // In chi tiết cuối cùng
        console.log('📊 CHI TIẾT TRANSACTION');
        console.log('========================');
        console.log(`TXID: ${txid}`);
        console.log(`Số lượng inputs: ${selection.selectedUTXOs.length}`);
        console.log(`Tổng input: ${selection.totalAmount.toFixed(8)} BTC`);
        console.log(`Số tiền gửi: ${amount.toFixed(8)} BTC`);
        console.log(`Địa chỉ nhận: ${toAddress}`);
        console.log(`Fee: ${selection.estimatedFee.toFixed(8)} BTC`);
        console.log(`Change: ${selection.changeAmount.toFixed(8)} BTC`);
        console.log(`Kích thước TX: ${selection.txSize} bytes`);
        console.log(`Fee rate: ${feeRate} sat/byte\n`);
        
        console.log('📝 INPUTS ĐÃ CHỌN:');
        selection.selectedUTXOs.forEach((utxo, index) => {
            console.log(`  ${index + 1}. ${utxo.txid}:${utxo.vout}`);
            console.log(`     Giá trị: ${utxo.amount.toFixed(8)} BTC`);
            console.log(`     Địa chỉ: ${utxo.address}`);
            console.log(`     Loại: ${utxo.addressType}`);
        });
        
        return txid;
        
    } catch (error) {
        console.error(`❌ Lỗi: ${error.message}`);
        throw error;
    }
}

// Chạy trực tiếp khi file được thực thi
if (require.main === module) {
    const args = process.argv.slice(2);
    
    if (args.length < 3) {
        console.log('📋 Cách sử dụng:');
        console.log('   node send_transaction.js <wallet_file> <to_address> <amount> [fee_rate]');
        console.log('\n📝 Ví dụ:');
        console.log('   node send_transaction.js pch.json mwqwZpPgGgRnvDF6NYuCgP4WEmXQk3QmAw 0.001 2');
        console.log('\n📖 Tham số:');
        console.log('   wallet_file: Tên file ví (ví dụ: pch.json)');
        console.log('   to_address:  Địa chỉ Bitcoin nhận tiền');
        console.log('   amount:      Số tiền gửi (BTC)');
        console.log('   fee_rate:    Fee rate (sat/byte, mặc định: 1)');
        process.exit(1);
    }
    
    const walletFile = args[0];
    const toAddress = args[1];
    const amount = parseFloat(args[2]);
    const feeRate = args[3] ? parseInt(args[3]) : 1;
    
    console.log('⚠️  Lưu ý: Hãy cập nhật cấu hình RPC trong file này trước khi chạy!');
    console.log(`   Host: ${RPC_CONFIG.host}`);
    console.log(`   Port: ${RPC_CONFIG.port}`);
    console.log(`   Username: ${RPC_CONFIG.username}`);
    console.log(`   Password: ${RPC_CONFIG.password}\n`);
    
    sendTransaction(walletFile, toAddress, amount, feeRate);
}

module.exports = {
    sendTransaction,
    getUTXOsWithDetails,
    coinSelection,
    createAndSignTransaction,
    broadcastTransaction
};