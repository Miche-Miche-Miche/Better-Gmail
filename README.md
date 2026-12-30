# Better Gmail

A [Tampermonkey](https://www.tampermonkey.net/) userscript that gives Gmail terracotta and forest colours, in light and dark.

- **Every state has its own signal:** unread is amber, bold and lighter; the open email has a border; ticked emails are filled brown; read emails are quiet.
- **Sender, subject, preview and date** each have their own shade.
- **No photo background:** plain colour instead of the theme picture.
- **Emails, Compose, menus and Settings** stay on cream, so they are readable in dark mode too.

It only changes colours. It reads no email and sends nothing.

## Install

1. Install the [Tampermonkey](https://www.tampermonkey.net/) browser extension.
2. Open the [script file](https://raw.githubusercontent.com/Miche-Miche-Miche/Better-Gmail/main/Better_Gmail.user.js) and select **Install**.
3. Reload Gmail.

Updates install automatically from the same file.

## Good to know

- Choose a picture theme in Gmail (Settings > Themes). The script hides the picture but needs that theme's white sidebar icons.
- Light, dark or off: on the Gmail tab, open the Tampermonkey menu and pick one under **Colours**.
- This replaces the earlier "Better Gmail inbox" script. Remove that one from Tampermonkey.
- Gmail changes its page from time to time. If a part goes back to Google's colours, the script needs an update.
