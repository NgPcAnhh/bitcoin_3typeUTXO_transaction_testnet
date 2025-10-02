# HƯỚNG DẪN SỬ DỤNG BITCOIN REGTEST

## BƯỚC 1: Khởi động Bitcoin Daemon
**Mô tả:** Chạy server Bitcoin ở chế độ Regtest (mạng thử nghiệm cục bộ)

```bash
cd Bitcoin/daemon
.\bitcoind -regtest
```

**Lưu ý:** Giữ terminal này mở để daemon tiếp tục chạy


## BƯỚC 2: Tạo wallet và địa chỉ
**Mô tả:** Tạo ví mới trên server và tạo địa chỉ để nhận tiền

```bash
cd Bitcoin/daemon
.\bitcoin-cli createwallet "mywallet"
.\bitcoin-cli getnewaddress
```

**Giải thích:** 
- `createwallet`: Tạo ví mới với tên "mywallet"
- `getnewaddress`: Tạo địa chỉ mới trong ví để nhận tiền


## BƯỚC 3: Mine blocks để có Bitcoin
**Mô tả:** Tạo 101 blocks và gửi phần thưởng về địa chỉ vừa tạo

```bash
.\bitcoin-cli generatetoaddress 101 [THAY_ĐỊA_CHỈ_VỪA_TẠO]
```

**Giải thích:** 
- Mine 101 blocks (cần ít nhất 101 để coinbase maturity)
- Mỗi block reward = 50 BTC
- Thay [THAY_ĐỊA_CHỈ_VỪA_TẠO] bằng địa chỉ từ bước 2


## BƯỚC 4: Kiểm tra số dư
**Mô tả:** Xem tổng số dư và chi tiết từng địa chỉ

```bash
.\bitcoin-cli getbalance
.\bitcoin-cli listreceivedbyaddress 0 true
```

**Giải thích:**
- `getbalance`: Hiển thị tổng số dư của wallet
- `listreceivedbyaddress`: Hiển thị chi tiết số dư từng địa chỉ


## BƯỚC 5: Tạo ví ngoài để nhận tiền
**Mô tả:** Tạo ví JavaScript bên ngoài mạng Bitcoin

```bash
cd b1/Regtest_v2/Regtest_v2
node wallet.js pcanh
```

**Giải thích:** Tạo file ví `pcanh.json.json` chứa private key và địa chỉ


## BƯỚC 6: Gửi tiền đến nhiều địa chỉ
**Mô tả:** Sử dụng sendmany để gửi tiền đến 2 địa chỉ cùng lúc

```bash
.\bitcoin-cli -rpcwallet="mywallet" sendmany "" "{ \"mk8wkb97nU7Ed2eLp1vZTUjFXV8Ptiwb8T\": 10, \"bcrt1qx2hsvcr5mfrp3gemmhkt495829st9fk4cmql0n\": 20 }"
```

**Cú pháp thay thế cho PowerShell:**
```powershell
.\bitcoin-cli -rpcwallet=`"mywallet`" sendmany `"`" `"{`\`"mk8wkb97nU7Ed2eLp1vZTUjFXV8Ptiwb8T`\`": 10, `\`"bcrt1qx2hsvcr5mfrp3gemmhkt495829st9fk4cmql0n`\`": 20}`"
```

**Giải thích:**
- Gửi 10 BTC đến địa chỉ đầu tiên
- Gửi 20 BTC đến địa chỉ thứ hai
- Sử dụng wallet "mywallet"


## BƯỚC 7: Xác nhận giao dịch
**Mô tả:** Tạo block mới để confirm giao dịch

```bash
.\bitcoin-cli generatetoaddress 1 [ĐỊA_CHỈ_VÍ_GỐC]
```

**Giải thích:** Tạo 1 block để giao dịch được confirm


## BƯỚC 8: Kiểm tra UTXO của ví ngoài
**Mô tả:** Kiểm tra số dư của ví JavaScript sau khi nhận tiền

```bash
node check_utxo.js pcanh.json.json
```

**Giải thích:** Kiểm tra UTXO (Unspent Transaction Output) của ví đã tạo


## BƯỚC 9: Thực hiện giao dịch từ ví ngoài
**Mô tả:** Gửi tiền từ ví JavaScript với tính toán fee tối ưu

```bash
node send_transaction.js pcanh.json.json bcrt1qezzfam8r7w97mltz5tlkghra0jfud7t5s0whl8 25 1
```

**Tham số:**
- `pcanh.json.json`: File ví nguồn
- `bcrt1qezzfam8r7w97mltz5tlkghra0jfud7t5s0whl8`: Địa chỉ đích  
- `25`: Số lượng BTC gửi
- `1`: Fee rate (sat/vB)

**Giải thích:** Script sẽ tự động tính toán fee, ký giao dịch và broadcast lên mạng

