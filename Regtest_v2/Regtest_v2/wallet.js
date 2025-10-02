const bitcoin = require('bitcoinjs-lib');

const ECPairFactory = require('ecpair').default;
const tinysecp = require('tiny-secp256k1');
const fs = require('fs');
const path = require('path');

// Khởi tạo thư viện ECC cho bitcoinjs-lib
bitcoin.initEccLib(tinysecp);

const ECPair = ECPairFactory(tinysecp);
const network = bitcoin.networks.regtest;

/**
 * Tạo ví Bitcoin mới cho mạng regtest
 * @param {string} walletName - Tên ví (tùy chọn)
 * @returns {Object} Đối tượng ví đã được tạo
 */
function createWallet(walletName = null) {
    // Tạo keyPair mới
    const keyPair = ECPair.makeRandom({ network });
    const privateKey = keyPair.toWIF();
    const publicKey = Buffer.from(keyPair.publicKey);

    // Tạo các loại địa chỉ khác nhau
    const p2pkh = bitcoin.payments.p2pkh({ pubkey: publicKey, network }); // Legacy
    const p2wpkh = bitcoin.payments.p2wpkh({ pubkey: publicKey, network }); // Native SegWit

    const addresses = {
        p2pkh: p2pkh.address,
        p2wpkh: p2wpkh.address
    };

    const wallet = {
        name: walletName || `wallet_${Date.now()}`,
        network: 'regtest',
        createdAt: new Date().toISOString(),
        privateKey,
        publicKey: publicKey.toString('hex'),
        addresses
    };

    console.log(`✅ Ví "${wallet.name}" đã được tạo thành công!`);
    console.log(`  P2PKH (Legacy):          ${addresses.p2pkh}`);
    console.log(`  P2WPKH (Native SegWit):  ${addresses.p2wpkh}\n`);

    return wallet;
}

/**
 * Khôi phục ví từ private key WIF
 * @param {string} privateKeyWIF - Private key ở định dạng WIF
 * @param {string} walletName - Tên ví (tùy chọn)
 * @returns {Object} Đối tượng ví được khôi phục
 */
function restoreWallet(privateKeyWIF, walletName = null) {
    const keyPair = ECPair.fromWIF(privateKeyWIF, network);
    const publicKey = Buffer.from(keyPair.publicKey);

    // Tạo các loại địa chỉ khác nhau
    const p2pkh = bitcoin.payments.p2pkh({ pubkey: publicKey, network });
    const p2wpkh = bitcoin.payments.p2wpkh({ pubkey: publicKey, network });

    const addresses = {
        p2pkh: p2pkh.address,
        p2wpkh: p2wpkh.address
    };

    const wallet = {
        name: walletName || `restored_wallet_${Date.now()}`,
        network: 'regtest',
        restoredAt: new Date().toISOString(),
        privateKey: privateKeyWIF,
        publicKey: publicKey.toString('hex'),
        addresses
    };

    console.log(`✅ Ví "${wallet.name}" đã được khôi phục thành công!`);
    console.log(`  P2PKH (Legacy):          ${addresses.p2pkh}`);
    console.log(`  P2WPKH (Native SegWit):  ${addresses.p2wpkh}\n`);

    return wallet;
}

/**
 * Lưu ví vào file JSON
 * @param {Object} wallet - Đối tượng ví
 * @param {string} filename - Tên file (tùy chọn, mặc định là tên ví)
 */
function saveWalletToFile(wallet, filename = null) {
    const walletDir = path.join(__dirname, 'wallets');
    
    // Tạo thư mục wallets nếu chưa có
    if (!fs.existsSync(walletDir)) {
        fs.mkdirSync(walletDir);
    }

    const fileName = filename || `${wallet.name}.json`;
    const filePath = path.join(walletDir, fileName);

    try {
        fs.writeFileSync(filePath, JSON.stringify(wallet, null, 2), 'utf8');
        console.log(`💾 Ví đã được lưu vào: ${filePath}`);
        return filePath;
    } catch (error) {
        console.error(`❌ Lỗi khi lưu ví: ${error.message}`);
        throw error;
    }
}

/**
 * Tải ví từ file JSON
 * @param {string} filename - Tên file hoặc đường dẫn đầy đủ
 * @returns {Object} Đối tượng ví đã được tải
 */
function loadWalletFromFile(filename) {
    let filePath;
    
    // Kiểm tra xem có phải đường dẫn đầy đủ không
    if (path.isAbsolute(filename)) {
        filePath = filename;
    } else {
        const walletDir = path.join(__dirname, 'wallets');
        filePath = path.join(walletDir, filename.endsWith('.json') ? filename : `${filename}.json`);
    }

    try {
        if (!fs.existsSync(filePath)) {
            throw new Error(`File không tồn tại: ${filePath}`);
        }

        const walletData = fs.readFileSync(filePath, 'utf8');
        const wallet = JSON.parse(walletData);
        
        console.log(`📂 Ví "${wallet.name}" đã được tải từ: ${filePath}`);
        return wallet;
    } catch (error) {
        console.error(`❌ Lỗi khi tải ví: ${error.message}`);
        throw error;
    }
}

/**
 * Liệt kê tất cả ví đã lưu
 * @returns {Array} Danh sách tên file ví
 */
function listSavedWallets() {
    const walletDir = path.join(__dirname, 'wallets');
    
    if (!fs.existsSync(walletDir)) {
        console.log('📁 Chưa có ví nào được lưu.');
        return [];
    }

    try {
        const files = fs.readdirSync(walletDir)
            .filter(file => file.endsWith('.json'))
            .map(file => file.replace('.json', ''));
        
        console.log(`📋 Tìm thấy ${files.length} ví đã lưu:`);
        files.forEach((name, index) => {
            console.log(`  ${index + 1}. ${name}`);
        });
        
        return files;
    } catch (error) {
        console.error(`❌ Lỗi khi liệt kê ví: ${error.message}`);
        return [];
    }
}

/**
 * Tạo ví mới và tự động lưu vào file
 * @param {string} walletName - Tên ví
 * @returns {Object} Đối tượng ví đã được tạo và lưu
 */
function createAndSaveWallet(walletName) {
    const wallet = createWallet(walletName);
    saveWalletToFile(wallet);
    return wallet;
}

module.exports = {
    createWallet,
    restoreWallet,
    saveWalletToFile,
    loadWalletFromFile,
    listSavedWallets,
    createAndSaveWallet
};

// Chạy trực tiếp khi file được thực thi
if (require.main === module) {
    console.log('🚀 Bitcoin Regtest Wallet Generator');
    console.log('=====================================\n');
    
    // Lấy tên ví từ command line argument hoặc sử dụng tên mặc định
    const walletName = process.argv[2] || `wallet_${Date.now()}`;
    
    console.log(`📝 Tạo ví với tên: "${walletName}"\n`);
    
    // Tạo ví mới và lưu vào file
    const newWallet = createAndSaveWallet(walletName);
    
    console.log('🔑 Private Key (WIF):', newWallet.privateKey);
    console.log('🗝️  Public Key (Hex):', newWallet.publicKey);
    console.log('\n✨ Ví đã được tạo và lưu thành công!');
    console.log('\n💡 Cách sử dụng:');
    console.log('   node wallet.js [tên_ví]');
    console.log('   Ví dụ: node wallet.js my_new_wallet');
}