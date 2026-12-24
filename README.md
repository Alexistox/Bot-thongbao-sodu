# Bot thông báo số dư

Website và bot Telegram báo biến động số dư ngân hàng, nhận dữ liệu qua webhook SePay.

- Báo tiền vào, tiền ra tới chat cá nhân, nhóm hoặc kênh Telegram
- Mỗi chat có bộ lọc riêng: tài khoản, loại giao dịch, số tiền tối thiểu, từ khóa, ẩn số dư
- Mẫu tin nhắn riêng cho từng chat, dùng biến `{{amount}}` kiểu SePay, có xem trước
- Đặt tên tài khoản, đổi tên và ID chat, gửi tin mẫu để kiểm tra kết nối (gửi được thì lưu luôn)
- Website xem, tìm, lọc, sửa giao dịch và tải CSV. Giao dịch đã sửa được đánh dấu, giữ số liệu gốc và khôi phục được
- API và webhook gửi đi theo định dạng SePay, mỗi khóa chỉ thấy tài khoản được chọn
- Lệnh bot: `/sodu`, `/homnay`, `/thang`, `/gd`, `/id`
- Bỏ qua webhook trùng, tự gửi lại khi Telegram lỗi

Cần Node.js 22.13 trở lên. Không cần cài thư viện ngoài.

## Cài đặt

1. Tạo bot với [@BotFather](https://t.me/BotFather) và lấy token.
2. Tạo file cấu hình rồi điền các giá trị:

   ```bash
   cp .env.example .env && chmod 600 .env
   ```

3. Kiểm tra và chạy:

   ```bash
   npm test && npm start
   ```

## Triển khai trên VPS

1. Trỏ tên miền về IP của VPS.
2. Chạy bằng pm2:

   ```bash
   pm2 start deploy/ecosystem.config.cjs && pm2 save
   ```

3. Chép `deploy/nginx.conf.example` vào `/etc/nginx/sites-available/`, sửa tên miền, tạo liên kết trong `sites-enabled`, rồi:

   ```bash
   nginx -t && systemctl reload nginx && certbot --nginx -d sodu.example.com
   ```

Cập nhật phiên bản: `git pull && pm2 restart bot-thongbao-sodu`.

## Gắn SePay

Tạo webhook trên [my.sepay.vn](https://my.sepay.vn):

| Mục | Giá trị |
| --- | --- |
| URL | `https://ten-mien-cua-ban/webhook/sepay` |
| Kiểu dữ liệu | `application/json` |
| Xác thực | HMAC-SHA256 (khuyên dùng) hoặc API Key |
| Tự động gửi lại khi máy chủ trả lỗi | Bật |

Chép khóa vào trang **Tài khoản SePay** trên website (hoặc `SEPAY_WEBHOOK_SECRET`/`SEPAY_API_KEY` trong `.env` trước lần chạy đầu), rồi bấm **Gửi thử** trên SePay. Trang **Kết nối** cho biết webhook gần nhất được nhận hay bị từ chối và vì sao.

## Tên chủ tài khoản

Webhook không gửi tên chủ tài khoản. Để lấy tên và danh sách tài khoản đang liên kết, tạo API Token ở my.sepay.vn (Cấu hình Công ty > API Access), điền vào trang **Tài khoản SePay**. Danh sách tự làm mới mỗi 30 phút.

## Nhiều tài khoản SePay

Trang **Tài khoản SePay** cho phép thêm nhiều tài khoản, mỗi tài khoản có URL webhook, khóa xác thực và API Token riêng. Tài khoản đầu tiên lấy từ `.env` ở lần chạy đầu và giữ URL `/webhook/sepay`. Khóa lưu trong `data/`, vì vậy hãy giữ kín cả bản sao lưu.

## API và webhook cho phần mềm khác

Trang **API và webhook** tạo API Token và webhook gửi đi. Mỗi cái chọn riêng tài khoản, loại giao dịch và có được xem số dư hay không.

API giống `my.sepay.vn/userapi`, chỉ đổi tên miền:

```bash
curl "https://ten-mien-cua-ban/userapi/transactions/list?limit=20" -H "Authorization: Bearer API_TOKEN"
```

Có `transactions` và `bankaccounts`, mỗi nhóm gồm `list`, `count`, `details/{id}`. Khác SePay ở các điểm:

- `id` giao dịch là số thứ tự trên website này; `id` tài khoản là số tài khoản
- Số dư là 0 khi khóa không được xem số dư
- Mỗi token gọi tối đa 5 lần mỗi giây

Webhook gửi đi có cùng nội dung và cách ký HMAC/API Key với SePay. Bên nhận trả mã 2xx là xong; lỗi thì gửi lại 12 lần trong khoảng 16 giờ. Một giao dịch có thể tới hai lần nên bên nhận cần bỏ qua `id` đã xử lý.

API Token chỉ lưu dạng băm, không xem lại được. Khóa webhook lưu trong `data/`.

## Nhiều bot

Trang **Bot Telegram** cho phép thêm bot, đổi token và xóa bot mà không cần khởi động lại. Mỗi chat chọn được bot gửi tin. Token lưu trong `data/`; `TELEGRAM_BOT_TOKEN` trong `.env` chỉ dùng cho lần chạy đầu tiên.

## Gắn chat Telegram

Nhắn `/start` cho bot, hoặc thêm bot vào nhóm/kênh. Mở trang **Chat nhận tin**, bật *Cho phép nhận thông báo* rồi lưu. Chat chưa duyệt không xem được dữ liệu nào. Cũng có thể thêm chat bằng ID khi bot đã ở trong nhóm.

Mẫu tin cho phép các thẻ `b i u s code pre a`. Dòng mà mọi biến đều không có dữ liệu sẽ tự ẩn.

## Cần biết

- Sửa giao dịch trên web đổi số liệu trên website, CSV, lệnh bot và API. Tin Telegram, webhook đã gửi và sổ của bot kế toán không đổi theo
- Số dư là số SePay gửi kèm giao dịch gần nhất, không phải truy vấn trực tiếp từ ngân hàng. Một số ngân hàng không cung cấp số dư.
- SePay ngừng gửi lại sau khoảng 33 phút. Nếu máy chủ dừng lâu hơn, hãy gửi lại thủ công từ nhật ký webhook trên SePay.
- Dữ liệu nằm trong `data/`. Sao lưu khi đang chạy: `sqlite3 data/sodu.db ".backup sao-luu.db"`.
- Không đưa `.env` và `data/` lên GitHub (đã có trong `.gitignore`).
