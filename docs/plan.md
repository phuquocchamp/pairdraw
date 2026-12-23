# Pairdraw: plan sản phẩm

## 0. Tên sản phẩm

| Tên | Ý nghĩa | npm | GitHub username | Nhận xét |
|---|---|---|---|---|
| **Pairdraw** | diagram + agent | Còn trống | Đã có người dùng | Nói đúng định vị, ngắn. Dùng org `pairdraw-app` hoặc `pairdraw-dev` |
| **Draftwire** | bản nháp + nối dây | Còn trống | Đã có người dùng | Trung tính, không bị bó vào chữ "AI" |
| **Drawpilot** | vẽ + pilot | Còn trống | Đã có người dùng | Dễ bị liên tưởng tới Copilot |

**Chọn: Pairdraw.** Trước khi công bố, kiểm tra EUIPO/USPTO và domain (`pairdraw.dev`, `.app`).

## 1. Định vị

**Trình soạn sơ đồ chạy local, sinh ra cho coding agent:** agent đọc, sửa và tự kiểm tra sơ đồ trên đúng file đang mở, còn người dùng thao tác hoàn toàn bằng bàn phím.

Đối thủ trực tiếp là `jgraph/drawio-mcp`. Bản đó theo mô hình "sinh sơ đồ một lần rồi mở ra", không sửa live, không có vòng tự kiểm tra, và plugin của nó gửi sơ đồ qua server hosted `mcp.draw.io`.

## 2. Kiến trúc

**Nguyên tắc:** MCP làm việc trực tiếp với engine drawio, không đi qua app. Engine drawio (mxGraph) cần DOM nên chạy trong Chromium headless do một daemon local điều khiển. Giao diện cho người dùng chỉ là một client xem và sửa, nên MVP không cần app desktop.

```
Claude Code ──stdio──> pairdraw mcp ─┐
hooks / CLI (pairdraw open) ─────────┼──socket──> pairdraw daemon (Node, 1 process/máy)
                                    │              ├─ Engine: Chromium headless chạy drawio + bridge.js
                                    │              │    (applyOps, layout, export, screenshot) 
                                    │              ├─ File I/O: .drawio trên đĩa, theo dõi file thay đổi
                                    │              └─ HTTP + WS trên 127.0.0.1 (có token)
Trình duyệt (tab editor) <──WS─────────────────────┘
  drawio UI đầy đủ + preset phím Excalidraw
```

- **Engine:**
  - drawio (Apache-2.0) làm git submodule, ghim phiên bản, **không sửa lõi**. Lý do: `EditorUi.js` khoảng 52.7k dòng, `Graph.js` khoảng 62.6k dòng, build bằng Ant + Closure Compiler, upstream không nhận PR.
  - Chạy trong Chromium headless qua `playwright-core`, ưu tiên Chrome đã cài trên máy (`channel: 'chrome'`), không có thì tải về.
  - Mỗi file đang mở có đúng một engine page chính.
- **Lớp cầu nối (`bridge.js`):** nạp vào trang drawio, lộ ra API ổn định (`applyOps`, `getSpec`, `getSelection`, `snapshot`, `export`). Action mới (khoá tool, đổi loại phần tử...) đăng ký lúc runtime qua bridge. MCP không gọi thẳng vào mã nội bộ của drawio.
- **Daemon:**
  - Là nơi duy nhất ghi dữ liệu. Thay đổi từ agent (MCP) và từ người dùng (tab editor) đều gửi về daemon và được áp dụng lần lượt theo thứ tự.
  - File `.drawio` trên đĩa là nguồn sự thật. Daemon lưu file sau mỗi patch, theo dõi thay đổi từ bên ngoài (git checkout, editor khác) và nạp lại.
  - Nhắm sơ đồ theo đường dẫn file. File chưa mở thì daemon tự mở trong engine.
  - Nhiều session Claude Code dùng chung một daemon.
- **MCP (`pairdraw mcp`):** proxy stdio mỏng. Daemon chưa chạy thì tự khởi động (lockfile + Unix socket / named pipe), đã chạy thì kết nối vào.
- **Tab editor:** trang drawio đầy đủ phục vụ từ daemon. Là bản sao của engine, đồng bộ hai chiều bằng cơ chế diff/patch theo page mà drawio dùng cho cộng tác realtime (`diffPages`/`patchPages` trong `EditorUi`). Mỗi patch của agent là một bước undo trong tab.
- **Sidebar Activity (tab editor):** panel bên phải, dưới dạng cột thứ năm của lưới CSS drawio, nằm cạnh format panel; đóng lại thì canvas lấy lại toàn bộ chiều rộng. Hiện theo thời gian thực mọi thứ MCP client và tab làm với file đang mở: nhóm theo phút, mỗi dòng là việc đã làm và tên tool, lỗi tô đỏ, lệnh chỉ đọc làm mờ, có bộ lọc All, Changes, Reads, Errors. Bấm một dòng thì mở chi tiết: giờ chính xác, thời gian chạy, tên client (`clientInfo.name`, proxy MCP gửi kèm mỗi RPC), tên các cell đã thêm, sửa, xóa nút "Show on canvas" (tô viền tím các cell, làm mờ phần còn lại, thu nhỏ cho vừa; Esc hoặc bấm vào canvas để thoát, không ghi vào file) và nút "Select". Daemon ghi mỗi RPC chạm tới file (và mỗi lần tab sửa) vào ring buffer 200 mục cho mỗi file, chỉ lưu metadata (không XML, token, URL mở một lần hay ảnh), phát mục bắt đầu và mục kết thúc qua WS sync, tab mới kết nối nhận backlog cùng lần sync đầu. Mở bằng nút "Activity" ở header hoặc `Cmd/Ctrl+Shift+X`.
- **Rail workspace (tab editor, quyết định 2026-12-14):** dải 48 px bên trái toàn bộ editor, cao hết màn hình. Mọi thứ bên phải rail (header, shapes panel, canvas, format panel) thuộc về diagram đang mở và giữ nguyên như drawio; logo Pairdraw chuyển từ header của drawio lên đầu rail. Rail có hai nút:
  - **Diagrams:** flyout 288 px đè lên canvas (canvas không co lại), đóng khi bấm ra ngoài hoặc Escape. Liệt kê các file đang mở trong tab (chấm trạng thái agent, số request đang chờ, số ghi chú) và file gần đây (file có lịch sử phiên bản, xếp theo lần thay đổi cuối, không phải lần mở cuối). Bấm một dòng thì mở file đó ngay trong tab này (tải lại trang, chờ các sửa đổi chưa được daemon xác nhận); nút mũi tên mở trong tab mới. Trình duyệt không cho chuyển sang một tab đã mở sẵn.
  - **New:** hộp thoại tạo diagram từ 8 template có sẵn của drawio (`apps/daemon/src/templates.ts`, tab chỉ gửi id), tên file và thư mục (mặc định là thư mục của diagram đang mở; gợi ý các thư mục đã biết, không có nút Browse vì trang web không đọc được đường dẫn thật). Daemon ghi file không nén, không bao giờ ghi đè (`wx`), tên phải là tên file `.drawio` trần.
  - Dữ liệu đến qua WS sync: daemon gửi `{t:"diagrams", open, recent, templates}` cho mọi tab khi tab mở hoặc đóng, ghi chú, request hay phiên bản thay đổi; tab gửi `{t:"create"}` và nhận `{t:"created"}`.
- **Trạng thái giữ qua lần restart daemon:** ghi chú của agent, Activity và yêu cầu từ canvas lưu trong `~/.pairdraw/state/<hash>.json` (quyền `0600`, ghi atomic, gộp ghi 300 ms). Cookie phiên của tab lưu dạng sha256 trong `~/.pairdraw/run/sessions.json`, nên tab đang mở tự nối lại sau khi daemon restart.
- **Sửa offline và đua với tải lại file (quyết định 2026-12-12):**
  - Tab mất kết nối vẫn cho sửa. Tab giữ bản trang mà daemon xác nhận lần cuối; khi nối lại, phần sửa `diff(bản xác nhận, bản hiện tại)` được áp lên nội dung mới của daemon rồi gửi như một thay đổi thường. Engine vẫn thắng khi cùng thuộc tính bị sửa hai nơi. Cell mà daemon đã có (gửi ngay trước lúc mất mạng) không bị chèn lần hai.
  - File đổi trên đĩa (git checkout, editor khác) trong lúc engine còn thay đổi chưa lưu (sửa từ tab đang chờ lưu): engine không nạp đè mà gộp như drawio, áp `diff(bản đĩa cũ, bản đĩa mới)` lên trang hiện tại rồi lưu. Cả hai đều còn; cùng một thuộc tính thì bản trên đĩa thắng. Engine không có gì chưa lưu thì nạp lại toàn bộ như trước.
- **Lịch sử phiên bản:** mỗi lần file trên đĩa đổi (patch của agent, tab lưu, chương trình khác ghi, khôi phục) daemon giữ một bản đầy đủ trong `~/.pairdraw/history/<hash>/` (ngoài repo của người dùng, tối đa 200 bản mỗi file), kèm tác giả (`disk`, `agent`, `tab`, `external`, `restore`), client MCP và tóm tắt. Bản 1 là nội dung lúc daemon thấy file lần đầu. `diff_versions` so theo ID cell bằng bộ đọc trang của drawio (thêm, xoá, đổi nhãn/style/cha/hai đầu/kích thước/đường đi, di chuyển). `restore_version` ghi lại bản cũ thành một bản mới.
- **Không có lint tự động trong Pairdraw (quyết định 2026-12-12):** luật cố định về cách vẽ (chồng lấn, edge cắt node...) báo sai với nhiều sơ đồ hợp lệ, ví dụ region/VPC/AZ/subnet lồng nhau hay giao nhau trong AWS. Việc kiểm tra chất lượng chuyển sang plugin Claude Code dưới dạng skill: agent tự chụp ảnh, đọc spec và soi theo checklist của từng loại sơ đồ (mục 7). Bridge vẫn từ chối patch làm hỏng model (ID trùng, xoá cell gốc, edge trỏ sai) và rollback toàn bộ patch lỗi: đó là validate dữ liệu, không phải luật về cách vẽ.
- **App desktop (v2):** Electron chỉ bọc URL của tab editor, thêm liên kết loại file `.drawio`. Extension VS Code (v2) mở cùng URL trong webview.
- **Bảo mật:**
  - MCP chạy stdio.
  - HTTP/WS của daemon chỉ nghe trên loopback, có bearer token và kiểm tra header Origin.
  - Socket local chỉ chủ máy đọc/ghi được (quyền `0600`).
  - Tab editor giữ CSP `connect-src 'self'`.
- **Pháp lý:**
  - Không dùng "draw.io"/"drawio" trong tên và logo.
  - Không dùng icon/stencil trong sản phẩm Atlassian.
  - Giữ đủ các thông báo license của Apache-2.0 (file `NOTICE`).

### Layout (ELK)

drawio v32.8 đã bỏ các layout kiểu cũ (`mxHierarchicalLayout`, `mxCompactTreeLayout`, `mxFastOrganicLayout`) và thay bằng ELK (elkjs, nằm sẵn trong `js/elk/`). Pairdraw dùng lại đúng các preset của drawio (`EditorUi.CSV_ELK_LAYOUTS`, `ElkLayout.MENU_PRESETS`) qua `graph.createLayouts`, không tự cấu hình ELK:

| Giá trị `algorithm` | Thuật toán | Dùng cho |
|---|---|---|
| `verticalflow` (mặc định) | ELK layered, trên xuống | Flowchart, kiến trúc |
| `horizontalflow` | ELK layered, trái sang phải | Pipeline, luồng dữ liệu |
| `verticaltree` | ELK mrtree, trên xuống | Cây phân cấp, org chart |
| `horizontaltree` | ELK mrtree, trái sang phải | Mind map |
| `radialtree` | ELK radial | Cây toả tròn |
| `organic` | ELK force | Mạng, đồ thị không có hướng |
| `stress` | ELK stress | Đồ thị dày |
| `circle` | `mxCircleLayout` | Vòng, chu trình |

- Chạy đồng bộ (`executeSync`) trong một lần cập nhật model, nên mỗi patch vẫn là một bước undo.
- **Node đã ghim:** ELK không có khái niệm node cố định. Engine chạy layout cho các node chưa ghim, giữ nguyên toạ độ node đã ghim, rồi đẩy các node khác ra khỏi vùng của node đã ghim để không đè lên nhau.
- **Phạm vi:** `scope` giới hạn layout vào một nhóm node (dùng `rootCellIds`/`cellFilter` của `ElkLayout`), phần còn lại của sơ đồ đứng yên.
- **Kích thước:** layout không đổi kích thước node (`resizeNodes: false`). Kích thước mặc định lấy theo loại shape (actor, cylinder... không dùng chung 120x60).
- **Rủi ro:** các preset là mã nội bộ của drawio và có thể đổi tên giữa các bản. Test của bridge chạy qua từng preset để phát hiện khi nâng cấp submodule.

### Contract cần viết trước khi code

| Contract | Nội dung |
|---|---|
| Spec gọn | Schema bản tóm tắt sơ đồ trả cho agent thay vì XML: node, edge, group, page, layer, nhãn, kiểu sơ đồ |
| Patch op | Danh sách thao tác có cấu trúc (thêm, xoá, sửa, nối, gom nhóm, layout lại vùng) theo ID, agent không tính toạ độ |
| ID ổn định | Quy tắc ánh xạ ID của spec ↔ `mxCell` id, giữ nguyên qua các lần sửa |
| Pin và "vùng của người dùng" | Lưu trong `.drawio` (style key hoặc custom property) để file tự mang theo |
| Ghi chú của patch | Cảnh báo của bridge khi áp dụng patch (`patch.pinned-not-moved`, `patch.removed-pinned`): mã, mức độ, ID phần tử |

## 3. Bố cục repo

Folder hiện tại là root repo (monorepo pnpm).

```
pairdraw/
  .claude-plugin/marketplace.json   # trỏ tới ./plugin, cài plugin thẳng từ repo
  docs/plan.md
  vendor/drawio/                    # git submodule, ghim tag
  apps/
    daemon/                         # engine host, file I/O, HTTP + WS, socket
    web/                            # tab editor: trang drawio + bridge + preset phím
  packages/
    bridge/                         # bridge.js nạp vào trang drawio
    spec/                           # schema spec, patch op, issue (contract)
    mcp/                            # proxy stdio
    cli/                            # bin pairdraw: mcp, open, render, diff
  plugin/                           # Claude Code plugin (mục 7)
  test/fixtures/                    # sơ đồ mẫu cho e2e
  LICENSE, NOTICE
```

## 4. Tính năng của drawio: giữ, tắt hay bỏ, và nâng cấp cho agent

**Cách đọc bảng:**

- **Giữ**: dùng nguyên như drawio.
- **Giữ + nâng cấp**: giữ và làm thêm để agent dùng tốt.
- **Tắt**: ẩn bằng config hoặc build target, không xoá code.
- **Bỏ**: không đưa vào bản build.

| Nhóm | Tính năng hiện có | Quyết định | Làm gì để chạy native với agent |
|---|---|---|---|
| Canvas lõi | Shape, edge, group, container, swimlane | Giữ + nâng cấp | Thao tác có cấu trúc, ID ổn định, agent không tính toạ độ |
| Cấu trúc | Page, layer, tag, khoá phần tử | Giữ + nâng cấp | Agent chỉ được sửa layer/page được phép. Phần tử đã khoá là "của người dùng" |
| Metadata | Custom properties, placeholder, link, tooltip | Giữ | Agent đọc và ghi được qua MCP |
| Thư viện shape | 70 bộ sidebar, hơn 10k shape | Giữ + nâng cấp | `search_shapes` có index theo ngữ nghĩa, trả về style chính xác |
| Style | Chuỗi style, theme, adaptive colors, style rules | Giữ, rút gọn UI | Agent dùng token của theme. Skill nhắc agent kiểm tra độ tương phản và cỡ chữ |
| Layout | Từ v32.8 drawio dùng ELK (`ElkLayout`) cho flow, tree, radial, organic, stress. Còn lại: circle, org chart, libavoid | Giữ, là phần lõi | Agent chọn preset có sẵn của drawio (mục 2, "Layout"), engine tự đặt vị trí. Layout lại từng phần, giữ node đã ghim |
| Sinh sơ đồ từ text | Mermaid, PlantUML, CSV, SQL | Giữ + nâng cấp | Chuyển đổi hai chiều. Lỗi cú pháp trả về kèm số dòng |
| Import | VSDX, GraphML, Gliffy, Lucid, Miro, EMF | Giữ VSDX/GraphML, tắt phần còn lại | |
| Export | PNG/SVG/PDF/HTML/VSDX, PNG/SVG có nhúng sơ đồ | Giữ | Agent export được qua MCP |
| Định dạng file | `.drawio` XML | Giữ + nâng cấp | Mặc định không nén, thứ tự thuộc tính cố định, diff trên Git đọc được |
| Lưu trữ | Các dịch vụ cloud, browser | Bỏ, chỉ giữ file local | |
| Cộng tác | P2PCollab, comment qua Drive | Bỏ P2P. Comment thì làm lại | Comment thành kênh chú thích giữa người và agent |
| Lịch sử | Revision, backup `.bkp`, bản nháp | Giữ + nâng cấp | Dòng thời gian ghi rõ ai sửa (người hay agent), diff theo ngữ nghĩa, khôi phục được. Daemon lưu lịch sử ở `~/.pairdraw/history/` (mục 2) |
| Tìm kiếm và lệnh | Find/replace, ô lệnh (`/`) | Giữ + nâng cấp | Thêm lệnh "Hỏi agent về vùng đang chọn" |
| Template | Khoảng 17 MB | Rút gọn | Bộ nhỏ, làm ví dụ mẫu cho skill |
| Plugin | anonymize, explore, tags, props, nextcloud, trello, replay... | Tắt mặc định | Giữ `anonymize` |
| Tích hợp | Teams, monday, Confluence/Jira, Office | Bỏ | |
| Server Java | Auth, proxy, export servlet | Bỏ | |
| PWA | Service worker, workbox | Bỏ | |
| Toán và vẽ tay | MathJax, freehand, rough | Giữ | |
| Embed và viewer | postMessage embed, lightbox | Giữ | Tab editor và extension VS Code (v2) dùng lại |
| Desktop | drawio-desktop: theo dõi file thay đổi, backup, CSP, auto-update, config doanh nghiệp | Bỏ trong MVP | Daemon tự làm theo dõi file và backup. App Electron ở v2 |
| i18n | Khoảng 60 ngôn ngữ | Giữ | |

## 5. Tính năng mới, thiết kế riêng cho agent

| Tính năng | Vì sao cần | Ưu tiên |
|---|---|---|
| Live bridge MCP: `get_diagram`, `get_selection`, `patch_diagram`, `screenshot`, `export_diagram` | Agent sửa đúng sơ đồ đang mở | P0, xong |
| Bản tóm tắt gọn của sơ đồ (spec thay vì XML) | Đọc ít hơn 2,6 đến 3,9 lần, sửa ít hơn 15 đến 270 lần (đo bằng `claude -p`, `evidence/I4-token-benchmark`) | P0, xong |
| `search_shapes`: tìm trong chỉ mục shape có sẵn của drawio (offline), trả style và kích thước dùng thẳng cho `addNode` | Agent dùng đúng icon AWS, Azure, GCP, Kubernetes thay vì đoán tên stencil | Nên có, xong |
| Skill tự kiểm tra (screenshot + spec + checklist theo loại sơ đồ) | Agent tự sửa lỗi trước khi báo xong, không bị luật cứng chặn nhầm | P0 |
| Ghi chú của agent trên header editor (`add_note`) | Agent báo cho người dùng đã đổi gì, cần quyết định gì | P0 |
| Ghim (pin) và vùng "của người dùng" | Không làm hỏng bố cục người dùng đã chỉnh tay | P0 |
| Xem trước thay đổi của agent: mỗi patch được tô viền xanh tới khi người dùng chấp nhận (`Alt+Enter`, tất cả) hoặc từ chối (`Alt+Backspace`, patch đang chọn, hoàn tác như một lần sửa trong tab), `]`/`[` chuyển qua lại | Review sơ đồ giống review code | P1, xong (theo từng patch, chưa theo từng cell) |
| Screenshot có nhãn ID đè lên từng phần tử (`screenshot` với `labels: true`) | Model đọc ảnh có thể chỉ đúng phần tử | P1, xong |
| Hàng đợi yêu cầu gửi từ canvas: `Cmd/Ctrl+K` mở ô hỏi kèm vùng chọn, agent lấy bằng `get_requests`, trả lời bằng `add_note` có `request` | Người chọn vài phần tử, gõ yêu cầu, agent làm | P1, xong (agent tự hỏi, chưa có thông báo đẩy) |
| Diff phiên bản theo ngữ nghĩa: `list_versions`, `diff_versions`, `restore_version` | "Thêm Redis, đổi luồng A→B", khôi phục khi cần | P1, xong (chưa có giao diện trong tab) |
| Ship dưới dạng Claude Code plugin, cài bằng 2 lệnh, có lệnh test cài đặt | Người dùng không cần clone repo hay cài gì thêm ngoài Node và Chrome (mục 9) | P0 |

## 6. Những chỗ thắng drawio chính thức

| Khía cạnh | drawio-mcp chính thức | Pairdraw |
|---|---|---|
| Mô hình làm việc | Sinh một lần rồi mở ra | Đọc, sửa từng phần, tự kiểm tra, lặp lại, trên file đang mở |
| Kiểm tra đúng sai | Chỉ có "repair pass" cho XML hỏng | Bridge validate từng patch + skill tự kiểm tra theo loại sơ đồ + agent reviewer |
| Chi phí token | Agent phải viết hoặc đọc XML đầy đủ | Spec gọn + patch nhỏ |
| Tôn trọng chỉnh sửa của người | Tạo lại thì mất bố cục | Pin, xem trước, chấp nhận hoặc từ chối |
| Riêng tư | Plugin kèm sẵn server hosted `mcp.draw.io` | Mặc định chạy local |
| UX bàn phím | Phím của drawio | Bộ phím kiểu Excalidraw + phím dành riêng cho agent |
| Cộng đồng | Không nhận PR | Nhận PR, đặc biệt các checklist theo loại sơ đồ |

**Chỗ không nên cạnh tranh:**

- Độ rộng thư viện shape.
- Độ chính xác khi chuyển Mermaid.
- Kênh phân phối (directory của claude.ai và ChatGPT).
- Tốc độ phát triển của jgraph.

Lõi cần đầu tư sâu: **vòng kiểm tra đúng sai và trải nghiệm sửa live**.

## 7. Claude Code plugin để kiểm tra đúng sai

**Ràng buộc từ tài liệu Claude Code:**

- Plugin không ship được `.claude/rules` hay CLAUDE.md. Luật bắt buộc mọi lúc thì làm bằng hook, kiến thức đọc khi cần thì đưa vào skill.
- Tên plugin không được bắt đầu bằng `claude-`.

### Kiểm tra bằng skill, không bằng lint

Pairdraw không có lint tự động. Agent tự kiểm tra theo vòng: `patch_diagram` → `screenshot` + `get_diagram` → soi theo checklist → sửa → `add_note` báo người dùng.

| Lớp | Ai làm | Kiểm tra gì |
|---|---|---|
| Dữ liệu | Bridge, mỗi patch | ID trùng, cell gốc/layer, edge trỏ tới node không tồn tại, style key không hợp lệ. Patch lỗi bị rollback toàn bộ |
| Checklist chung | Skill `diagramming` | Node không đè nhau, edge không cắt qua node không liên quan, nhãn đọc được, khoảng cách và căn lề đều, hướng luồng rõ, không đụng vào cell người dùng đã ghim |
| Checklist theo loại | `skills/diagramming/kinds/*.md` | **AWS:** tài nguyên nằm đúng boundary Region > VPC > AZ > subnet, icon đúng, luồng dữ liệu có nhãn. Flowchart, sequence, swimlane, C4 và class viết lại từ diagram đã vẽ và kiểm tra (`diagrams/pairdraw-*.drawio`). BPMN đã xoá vì chưa kiểm chứng |
| Độ trung thực, nhìn tổng thể | Agent `diagram-reviewer` (chỉ đọc) | Thiếu hoặc bịa thực thể so với yêu cầu, chấm theo checklist, trả danh sách việc cần sửa |

Skill ghi rõ những gì **không** phải lỗi: lồng trong boundary (region, VPC, AZ, subnet, swimlane, C4 boundary, group), boundary giao nhau có chủ ý (cột AZ cắt hàng subnet), edge đi xuyên mép boundary.

### Cấu trúc plugin

```
plugin/                       # marketplace ở .claude-plugin/marketplace.json của gốc repo
  .claude-plugin/plugin.json
  .mcp.json                   # node ${CLAUDE_PLUGIN_ROOT}/server/pairdraw.mjs mcp: proxy stdio, tự khởi động daemon
  server/                     # bản build tự chứa: MCP proxy, daemon, bridge, tab editor
  package.json + lockfile     # playwright-core, Claude Code tự cài khi cài plugin
  bin/pairdraw                 # CLI: open, doctor (bin/ có trên PATH của tool Bash)
  skills/
    diagramming/SKILL.md      # quy trình: đọc → lập kế hoạch → patch → tự kiểm tra → sửa → add_note
    diagramming/kinds/        # architecture, aws, c4, class, erd, flowchart, sequence, swimlane (.md)
    review/SKILL.md           # /pairdraw:review
  agents/diagram-reviewer.md  # chỉ đọc, dùng screenshot + get_diagram, chấm theo checklist
  hooks/hooks.json
```

### Hook

Hook không chặn vì chất lượng sơ đồ, chỉ giữ hai việc:

| Hook | Làm gì |
|---|---|
| `SessionStart` | Chỉ khi repo có `*.drawio` hoặc `.pairdraw/`: chèn vài dòng nhắc dùng skill `diagramming` và vòng tự kiểm tra |
| `PreToolUse` cho `Write\|Edit\|MultiEdit\|NotebookEdit` trên `*.drawio`, và `Bash` có lệnh ghi vào `*.drawio` | Chặn sửa XML thô, hướng agent sang `patch_diagram` (tạo file mới cũng bằng `patch_diagram`) |

**Quy ước riêng cho từng dự án:** để sau. Nếu cần, đặt trong `.pairdraw/` dưới dạng tài liệu skill đọc thêm (quy ước đặt tên, bộ icon), không phải luật chặn.

## 8. Phím tắt: học từ Excalidraw

**drawio đã có sẵn:**

- Phím chữ để chèn shape: `A` text, `S` note, `D` hình chữ nhật, `F` ellipse, `R` hình thoi, `C` edge, `L` link, `X` vẽ tay.
- `Alt+Shift+Mũi tên`: nhân bản phần tử và nối luôn.
- `Alt+Mũi tên`: chọn phần tử gần nhất theo hướng đó.
- `/`: mở ô lệnh.
- Cấu hình `keyboardShortcuts` để đổi phím mà không sửa lõi.

**Điểm hay của Excalidraw nên học:**

| Excalidraw | Ý nghĩa | Áp dụng |
|---|---|---|
| Mỗi tool có 2 phím: chữ cái và số (`V/1`, `R/2`, `D/3`, `O/4`, `A/5`, `L/6`, `P/7`, `T/8`, `E/0`) | Một tay vẫn bấm được, dễ nhớ | Có, đây là điểm khác lớn nhất |
| `Q` khoá tool | Vẽ liên tục nhiều shape cùng loại | Có, cần viết thêm action |
| `Tab`/`Shift+Tab` đổi loại phần tử | Đổi hình chữ nhật ↔ hình thoi ↔ ellipse | Có, nối vào "Replace shape" |
| `Ctrl+Mũi tên` tạo node flowchart, `Alt+Mũi tên` di chuyển giữa các node | Dựng flowchart bằng bàn phím | Map sang action có sẵn. `Ctrl+Mũi tên` của drawio đang dùng để resize |
| `Shift+1` vừa khung toàn bộ, `Shift+2` vừa khung vùng chọn | Điều hướng nhanh | Có |
| `S`/`G` mở bảng chọn màu viền/màu nền | Đổi style nhanh | Có |
| `H` hand tool, `Alt+Z` zen mode, `Alt+R` chế độ chỉ xem | Tập trung | Có |

**Xung đột cần chọn một bên:**

| Phím | drawio | Excalidraw |
|---|---|---|
| `A` | text | arrow |
| `D` | hình chữ nhật | hình thoi |
| `R` | hình thoi | hình chữ nhật |
| `F` | ellipse | frame |
| `L` | link | line |
| `S` | note | màu viền |

Cách xử lý: làm 2 bộ phím (preset) **"Excalidraw" (mặc định)** và **"draw.io classic"**, cài đặt qua `Editor.keyboardShortcuts`.

**Phím dành riêng cho agent (đề xuất):**

- `Cmd/Ctrl+K`: hỏi agent về vùng đang chọn.
- `Alt+Enter` / `Alt+Backspace`: chấp nhận / từ chối thay đổi của agent.
- `]` / `[`: chuyển qua lại giữa các thay đổi.
- `Cmd+Shift+L`: mở danh sách ghi chú của agent.
- `Cmd+Shift+X`: mở hoặc đóng sidebar Activity (drawio và hai preset đều chưa dùng tổ hợp này).

## 9. Kiểm thử và phân phối

**Kiểm thử:**

- Bộ sơ đồ mẫu (`test/fixtures/`) cho bridge: patch hợp lệ, patch lỗi phải rollback.
- Contract test cho MCP: mỗi tool, mỗi patch op, kết quả so với file `.drawio` mong đợi.
- E2E: daemon + tab editor bằng Playwright, kiểm tra đồng bộ hai chiều và undo.
- Benchmark token: cùng bộ prompt, so số token giữa spec gọn + patch và XML đầy đủ.
- Eval chất lượng agent: cho agent reviewer chấm sơ đồ theo checklist sau lần chạy đầu và sau vòng tự kiểm tra.

**Phân phối (MVP, P0): Claude Code plugin qua marketplace của repo**

Plugin cài từ marketplace được copy vào `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/`, chỉ thư mục plugin được copy. Vì vậy plugin phải tự chứa đủ, không được trỏ ra `../packages`.

| Phần | Cách làm |
|---|---|
| Marketplace | `.claude-plugin/marketplace.json` ở gốc repo, tên `pairdraw`, một plugin `pairdraw` với `source: "./plugin"` |
| Mã chạy | Bước build gộp MCP proxy, daemon, bridge và tab editor thành `plugin/server/` (JS thuần, không cần Node chạy được TypeScript). Bản build được commit để cài thẳng từ GitHub |
| Thư viện native | `playwright-core` để ngoài bundle, ghim phiên bản chính xác trong `plugin/package.json` + `package-lock.json`: Claude Code tự cài khi cài plugin |
| drawio webapp (138 MB) | Không đưa vào plugin. Lần chạy đầu daemon tải bản drawio đã ghim phiên bản và kiểm tra sha256, lưu vào `${CLAUDE_PLUGIN_DATA}` (giữ qua các lần update). Biến `PAIRDRAW_DRAWIO_DIR` cho phép dùng thư mục có sẵn (dev dùng `vendor/drawio`) |
| Chrome | Dùng Chrome đã cài. Không có thì báo lỗi rõ ràng kèm cách cài |
| Lệnh cho người dùng | `bin/pairdraw` (có trên PATH của tool Bash): `open <file>`, `doctor` (kiểm tra Node, Chrome, drawio đã tải, daemon). Thêm skill `/pairdraw:doctor` |

**Cài đặt (người dùng):**

```
claude plugin marketplace add phuquocchamp/pairdraw
claude plugin install pairdraw@pairdraw
```

Trong session: `/plugin marketplace add phuquocchamp/pairdraw` rồi `/plugin install pairdraw@pairdraw`. Cập nhật: `claude plugin update pairdraw@pairdraw`. Gỡ: `claude plugin uninstall pairdraw@pairdraw`.

**Kiểm thử bản đóng gói (dev):**

| Lệnh | Kiểm tra gì |
|---|---|
| `pnpm build:plugin` | Build lại `plugin/server/`, CI báo lỗi nếu bản commit lệch với bản build |
| `claude plugin validate . --strict` | Manifest của marketplace và plugin hợp lệ, cảnh báo cũng tính là lỗi |
| `claude --plugin-dir ./plugin` | Chạy thử plugin trong một session, xem `/mcp` thấy `plugin:pairdraw:pairdraw` |
| `pnpm test:plugin-install` | Cài thật vào một thư mục cấu hình Claude tạm (marketplace add từ thư mục repo, install), rồi chạy MCP từ bản trong cache: tạo sơ đồ, patch, screenshot, mở editor. Bắt lỗi trỏ ra ngoài thư mục plugin |
| `claude plugin eval plugin` | Eval: agent dùng plugin vẽ vài loại sơ đồ, chấm theo checklist (sau MVP) |

- Hỗ trợ macOS và Linux trước, Windows sau (named pipe).
- Submodule drawio: cập nhật theo bản phát hành của upstream, ưu tiên bản vá bảo mật. Mỗi lần nâng cấp đổi luôn phiên bản và sha256 đã ghim.

## 10. Lộ trình

| Giai đoạn | Nội dung | Xong khi |
|---|---|---|
| **Prototype** | Mục 11 | Cả 4 rủi ro có kết quả rõ (làm được / cần đổi hướng) |
| **MVP** | Daemon + engine headless, MCP proxy, tab editor trên trình duyệt (chỉ file local, tắt cloud), ship dạng plugin qua marketplace của repo (cài bằng 2 lệnh, có `test:plugin-install`), plugin có skill `diagramming` (checklist theo loại sơ đồ) + 2 hook, ghi chú của agent trên header, preset phím Excalidraw | Agent tạo và sửa được sơ đồ đang mở trong tab, người sửa song song không mất dữ liệu, agent tự kiểm tra và báo lại bằng ghi chú |
| **v1** | Agent reviewer, thêm checklist theo loại sơ đồ, xem trước thay đổi, diff phiên bản, hàng đợi yêu cầu từ canvas, screenshot có nhãn ID | Đã có: reviewer, xem trước theo patch, diff và khôi phục phiên bản qua MCP, hàng đợi yêu cầu, screenshot có nhãn, bắt tay phiên bản (proxy MCP mới hơn thay daemon cũ đang chạy). Còn: chấp nhận hoặc từ chối từng cell, giao diện lịch sử trong tab, thông báo yêu cầu mới cho agent, giữ bản 1 khi lịch sử chạm giới hạn 200 |
| **v2** | App Electron (bọc URL tab editor), extension cho VS Code, checklist từ cộng đồng, Windows | |

## 11. Prototype cần làm trước

1. Nạp drawio (submodule, không sửa lõi) vào Chromium headless và chạy được `applyOps` qua bridge.
2. Đồng bộ engine ↔ tab editor bằng `diffPages`/`patchPages`, mỗi patch của agent là một bước undo trong tab.
3. Tắt cloud, plugin, PWA chỉ bằng config hoặc `urlParams`. Xác minh `Editor.keyboardShortcuts` đủ để làm preset phím.
4. Đo độ trễ vòng patch → trả kết quả, và thời gian khởi động daemon lần đầu.
5. Xem model thấy chính xác nội dung gì khi hook trả về `block` (đã đo, xem `evidence/T5-plugin`).

## 12. Câu hỏi còn mở

- Mô hình phát hành (mã nguồn mở hoàn toàn hay có bản trả phí). License đã chốt: Apache-2.0 (file `LICENSE` ở gốc repo), marketplace ở `phuquocchamp/pairdraw` (2026-12-12).
- Người dùng mục tiêu đầu tiên: dev dùng Claude Code viết tài liệu kiến trúc, hay rộng hơn.
- Chromium: chỉ dùng Chrome đã cài, hay luôn tải bản riêng (khoảng 150 MB) để ổn định.
- Lịch sử phiên bản: tạm đặt ở `~/.pairdraw/history/` (theo máy, không vào repo). Cần quyết định có thêm tuỳ chọn lưu trong repo (`.pairdraw/history/`) để commit hay không.

## Nguồn

- [jgraph/drawio](https://github.com/jgraph/drawio) (bản 32.8.3)
- [jgraph/drawio-desktop](https://github.com/jgraph/drawio-desktop) (bản 32.8.0)
- [jgraph/drawio-mcp](https://github.com/jgraph/drawio-mcp)
- [Excalidraw HelpDialog.tsx](https://github.com/excalidraw/excalidraw/blob/master/packages/excalidraw/components/HelpDialog.tsx)
- [Claude Code plugin components](https://code.claude.com/docs/en/plugins/components.md)
- [Claude Code hooks](https://code.claude.com/docs/en/hooks.md)
- [Claude Code skills](https://code.claude.com/docs/en/skills.md)
