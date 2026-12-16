## v0.24.0 更新内容 / What's new

- **会话在标签页里打开，可以同时开着多个**：标签栏最左边是固定的「浏览」，首页、文件夹、搜索、Token 用量、导出与外部会话列表都在里面，用法和原来一样；从会话列表、Prompt 卡片或搜索结果点开会话就多一个标签，已经开着的直接切过去，从搜索结果点开时跳到命中的消息并填好查找词。外部会话也开在标签里。只有「浏览」时不显示标签栏。
- **每个标签记住读到哪里**：阅读位置、查找词和工具块的展开状态各自保留，切回来接着看。最近看过的 5 个会话标签切换是瞬间的，更早的切回来时重新显示并回到原来的位置。关掉应用再打开时恢复上次开着的标签。
- **标签的操作**：点 × 或鼠标中键关闭，右键可「关闭其他」「关闭右侧」；⌘/Ctrl+1–9 切换标签（1 是「浏览」），Ctrl+Tab 切到下一个，⌘/Ctrl+W 关闭当前会话标签。会话页的「返回」改为切回「浏览」，标签保留。
- **macOS 的 ⌘W 改为关闭标签**：原来 ⌘W 会关掉整个窗口；现在 ⌘W 关当前会话标签，只剩「浏览」时才关窗口，⇧⌘W 直接关窗口。

- **Sessions open in tabs, several at once**: the tab strip starts with a fixed "Browse" tab that holds home, folders, search, token usage, export and the external session list, working as before. Opening a session from a session list, a prompt card or a search result adds a tab, or switches to it if it is already open; a search result jumps to the matching message with the find box filled. External sessions open in tabs too. The tab strip stays hidden while only Browse is open.
- **Each tab remembers where you were**: reading position, find query and expanded tool blocks are kept per tab. The five most recently viewed session tabs switch instantly; older ones redraw and return to the same place. Tabs come back the next time you start the app.
- **Working with tabs**: close a tab with × or a middle click, or right-click for "Close other tabs" and "Close tabs to the right". ⌘/Ctrl+1–9 switches tabs (1 is Browse), Ctrl+Tab goes to the next tab, and ⌘/Ctrl+W closes the current session tab. "Back" on a session page now switches to Browse and keeps the tab open.
- **⌘W closes a tab on macOS**: ⌘W used to close the whole window. It now closes the current session tab and only closes the window when Browse is the last tab left; ⇧⌘W closes the window directly.
