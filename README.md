# Bot thông báo số dư

Website và bot Telegram báo biến động số dư ngân hàng, nhận dữ liệu qua webhook SePay.

- Báo tiền vào, tiền ra tới chat cá nhân, nhóm hoặc kênh Telegram
- Mỗi chat có bộ lọc riêng: tài khoản, loại giao dịch, số tiền tối thiểu, từ khóa, ẩn số dư
- Mẫu tin nhắn riêng cho từng chat, dùng biến `{{amount}}` kiểu SePay, có xem trước
- Đặt tên tài khoản, đổi tên và ID chat, gửi tin mẫu để kiểm tra kết nối
- Website xem, tìm, lọc giao dịch và tải CSV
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

Chép khóa vào `SEPAY_WEBHOOK_SECRET` (HMAC) hoặc `SEPAY_API_KEY` trong `.env`, khởi động lại, rồi bấm **Gửi thử** trên SePay. Trang **Kết nối** cho biết webhook gần nhất được nhận hay bị từ chối và vì sao.

## Tên chủ tài khoản

Webhook không gửi tên chủ tài khoản. Để lấy tên và danh sách tài khoản đang liên kết, tạo API Token ở my.sepay.vn (Cấu hình Công ty > API Access), điền vào `SEPAY_API_TOKEN` trong `.env` rồi khởi động lại. Danh sách tự làm mới mỗi 30 phút.

## Gắn chat Telegram

Nhắn `/start` cho bot, hoặc thêm bot vào nhóm/kênh. Mở trang **Chat nhận tin**, bật *Cho phép nhận thông báo* rồi lưu. Chat chưa duyệt không xem được dữ liệu nào. Cũng có thể thêm chat bằng ID khi bot đã ở trong nhóm.

Mẫu tin cho phép các thẻ `b i u s code pre a`. Dòng mà mọi biến đều không có dữ liệu sẽ tự ẩn.

## Cần biết

- Số dư là số SePay gửi kèm giao dịch gần nhất, không phải truy vấn trực tiếp từ ngân hàng. Một số ngân hàng không cung cấp số dư.
- SePay ngừng gửi lại sau khoảng 33 phút. Nếu máy chủ dừng lâu hơn, hãy gửi lại thủ công từ nhật ký webhook trên SePay.
- Dữ liệu nằm trong `data/`. Sao lưu khi đang chạy: `sqlite3 data/sodu.db ".backup sao-luu.db"`.
- Không đưa `.env` và `data/` lên GitHub (đã có trong `.gitignore`).
