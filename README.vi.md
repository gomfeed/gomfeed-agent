# Gomfeed agent

[English](README.md)

Agent Gomfeed chạy trên chính máy tính của bạn. Nó nhận job từ hub Gomfeed mà bạn đã đăng ký, rồi chạy job đó trong Chrome, ở một profile Chrome riêng mà agent giữ cho từng profile của nó. Repo này chứa code chạy trên máy bạn, để bạn đọc được và kiểm được một bản phát hành tải về có đúng là build từ code này không.

Cách dễ nhất là dùng ứng dụng Gomfeed (`apps/desktop`): tải [`Gomfeed-universal.dmg`](https://github.com/gomfeed/gomfeed-agent/releases/latest/download/Gomfeed-universal.dmg) cho macOS 13 trở lên hoặc [`Gomfeed-Setup-x64.exe`](https://github.com/gomfeed/gomfeed-agent/releases/latest/download/Gomfeed-Setup-x64.exe) cho Windows 10 và 11. Ứng dụng cài agent, hướng dẫn bạn thiết lập trong một cửa sổ và nằm sẵn trên thanh menu hoặc khay hệ thống. Ứng dụng chưa được ký bằng chứng chỉ của Apple hay Microsoft, nên lần mở đầu tiên hệ điều hành sẽ hỏi lại một lần: trên macOS, vào Cài đặt hệ thống → Quyền riêng tư & Bảo mật → Vẫn mở; trên Windows, bấm Thông tin thêm → Vẫn chạy. Các tệp của ứng dụng cũng có trong `SHA256SUMS.txt` của bản phát hành như mọi tệp khác.

Để cài bằng terminal:

```sh
curl -fsSL https://gomfeed.com/install.sh | sh          # macOS
brew install gomfeed/tap/gomfeed                        # macOS, Homebrew
```

```powershell
irm https://gomfeed.com/install.ps1 | iex               # Windows PowerShell
```

Sau đó chạy `gomfeed setup`: lệnh này đăng nhập máy tính qua trình duyệt, mở profile Chrome của agent để bạn đăng nhập các mạng xã hội, kiểm tra mọi thứ rồi chạy agent ở chế độ nền. Script cài nằm trong [`packaging/install/`](packaging/install/); chúng chỉ cài cho tài khoản người dùng của bạn, không cần sudo hay quyền quản trị, và kiểm file tải về với `SHA256SUMS.txt`. Để gỡ cài đặt: `curl -fsSL https://gomfeed.com/install.sh | sh -s -- --uninstall`, `$env:GOMFEED_UNINSTALL=1; irm https://gomfeed.com/install.ps1 | iex`, hoặc `gomfeed daemon remove` rồi `brew uninstall gomfeed`. Phiên đăng nhập, profile và log vẫn được giữ lại; muốn xóa hết thì xóa thư mục `gomfeed-agent` mà script in ra.

## Dữ liệu của bạn

- Phiên đăng nhập mạng xã hội của bạn không rời khỏi máy. Bạn đăng nhập mỗi mạng một lần, trong cửa sổ mà `gomfeed profile open <tên>` mở ra; agent làm việc trong profile Chrome đó và không bao giờ gửi mật khẩu hay cookie của nó lên hub. Agent mở Chrome khi chạy job và chỉ đóng cửa sổ do chính nó mở.
- Không có gì được đăng từ tài khoản của bạn cho tới khi bạn bật đăng bài bằng `gomfeed writes on` trên máy này.
- Agent chỉ nói chuyện với hub bạn đã đăng ký, và chỉ cài bản cập nhật được ký bằng khóa của dự án.

## Kiểm file tải về

Mỗi bản phát hành trên [trang Releases](https://github.com/gomfeed/gomfeed-agent/releases) có các file cài đặt nén (`gomfeed-<version>-darwin-arm64.tar.gz`, `gomfeed-<version>-darwin-x64.tar.gz`, `gomfeed-<version>-win32-x64.zip`), file `SHA256SUMS.txt`, và một attestation build do GitHub Actions của repo này tạo.

1. So checksum:

   ```sh
   shasum -a 256 -c SHA256SUMS.txt --ignore-missing     # macOS
   sha256sum -c SHA256SUMS.txt --ignore-missing         # Linux
   ```

   Trên Windows: `Get-FileHash .\gomfeed-<version>-win32-x64.zip` rồi so với dòng tương ứng trong `SHA256SUMS.txt`.

2. Kiểm file được build bởi workflow phát hành của repo này, từ tag phát hành `v<version>`:

   ```sh
   gh attestation verify gomfeed-<version>-darwin-arm64.tar.gz \
     --repo gomfeed/gomfeed-agent \
     --signer-workflow gomfeed/gomfeed-agent/.github/workflows/release-agent.yml \
     --source-ref refs/tags/v<version>
   ```

   Bản build test cũng có attestation, nhưng không bao giờ build từ tag, nên `--source-ref` sẽ từ chối.

3. Bản cập nhật do chính agent kiểm: mọi danh mục phát hành và mọi phiên bản đều được ký bằng khóa ed25519, và agent cùng launcher chỉ nhận các khóa ghim trong [`apps/agent/release/manifest-public-keys.txt`](apps/agent/release/manifest-public-keys.txt). Để tự kiểm một danh mục phát hành đã tải:

   ```sh
   node apps/agent/scripts/release-manifest.ts verify --in index.json --sig index.json.sig
   ```

## Giấy phép, nói dễ hiểu

Code này theo [Functional Source License 1.1, giấy phép tương lai Apache 2.0](LICENSE) (FSL-1.1-ALv2). Tóm lại:

- Bạn được đọc, sửa, build và chạy, kể cả trong công ty.
- Bạn không được dùng nó để làm sản phẩm hay dịch vụ cạnh tranh với Gomfeed.
- Hai năm sau khi mỗi phiên bản phát hành, phiên bản đó cũng được cấp phép theo Apache License 2.0.

Phần tóm tắt này không phải giấy phép. Văn bản trong [LICENSE](LICENSE) mới là cái áp dụng. Tên và logo Gomfeed không được cấp phép; xem [TRADEMARKS.md](TRADEMARKS.md).

## Đóng góp và bảo mật

Bạn cứ mở issue. Hiện chưa nhận pull request; xem [CONTRIBUTING.md](CONTRIBUTING.md). Báo lỗ hổng bảo mật một cách riêng tư theo hướng dẫn trong [SECURITY.md](SECURITY.md).

Repo này được xuất bản từ monorepo Gomfeed, nơi là nguồn gốc. Commit ở đây do script đồng bộ tạo, không viết tay.
