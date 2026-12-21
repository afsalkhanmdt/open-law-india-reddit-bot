# Open Law India Reddit reference bot

Independent, non-partisan civic reference app. The application monitors new posts and comments only in Devvit installations that Reddit has authorized and local moderators have explicitly opted into. **Public automated replies are OFF by default.** The repository contains implementation and tests, not evidence of Reddit approval or installation.

## How it works

- Devvit post/comment triggers, no scraping or third-party Reddit credentials.
- Match unambiguous named legal references against the current [Open Law India catalogue](https://openlawindia.org/catalog.json). A limited set of aliases supports common titles. Ambiguous, generic, sensitive, removed, stale, locked, or reported content is skipped or handled conservatively.
- Dry run counts matches without sending replies. Only the exact opt-in command (e.g. `!openlaw Consumer Protection Act`) can generate a public response. Users can explicitly request resources without receiving unsolicited promotions.
- The bot sends a neutral reference, distinguishes law/bill/citizen draft, advises checking sources, and identifies itself. It has no authority to give personalized legal advice.
- Catalog fetches use only fixed public site URLs, without sending Reddit text, IDs, or usernames. No external model, cross-site user tracking, DMs, voting, or scraping.
- One reply attempt per thread (30-day hold), one per installation in a rolling 24 hours, and one per reference per installation per seven days. At most five explicitly authorized installations; therefore up to five attempts in 24 hours in steady configuration. Atomic Redis NX reservations prevent overlapping triggers. Ambiguous send failures are never retried.
- A report, removal, or deletion of a known bot reply pauses the installation. The global and local reply toggles are kill switches. Disable/uninstall to stop immediately. Re-enable only after resolving the specific issue. A persistent pause intentionally requires maintenance rather than auto-resume.

## Setup and activation

1. Sign into [Reddit for Developers](https://developers.reddit.com/), create a Devvit developer profile and register the app. The proposed slug is `oli-reference`; select an available slug if necessary and update `devvit.json`.
2. Request Reddit review for the described use case and the external fetch domain `openlawindia.org`. See [Responsible Builder Policy](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy) and [Devvit Rules](https://developers.reddit.com/docs/devvit_rules). No Reddit data monitoring until access is approved.
3. Run `npm ci`, `npm test`, `npm run build`, `npm run check:catalog`. Use Node 24. Follow the [Devvit CLI](https://developers.reddit.com/docs/guides/tools/devvit_cli) registration, upload and publish process with the registered developer account. Test in a private, moderator-controlled subreddit after obtaining the appropriate permission.
4. After Reddit grants access, set the global `redditApproval` and `communities` fields only for communities with documented permission. Have each installing moderator enable `moderatorConsent`. Keep both reply toggles false until playtesting and public-reply permission are complete.
5. After approval, enable the global `liveReplies` and local `localReplies` for explicitly permitted installations only. Publish a clear community explanation of the command. Update the approved community list only when approvals change.

Proposed communities (not approved): r/LegalAdviceIndia, r/developersIndia, r/IndianWorkplace, r/Kerala, r/india. No communities are enrolled or contacted by this project.

## Monitoring and privacy

GitHub Actions checks tests, build and the public catalogue daily at 07:47 IST and on changes. Failed runs are visible in Actions and can be included in the existing Open Law India Watchdog; GitHub notifications depend on account settings. No routine public messages. Devvit logs only fixed exception codes (not Reddit text or IDs). Daily installation health checks log catalog failures or paused states; successful checks are silent. Dry-run counts expire after seven days; catalogue cache expires after 15 minutes. Dedup and reply ID mappings expire after 30 days and deletion events remove corresponding identifiers. No user profiles or raw post/comment text are retained. The code is deliberately conservative and English-only initially.

Devvit hosting and Redis are provided by Reddit subject to current plan and approval. GitHub Actions uses the public repository free allocation. No paid model, separate database or server is required. Target additional infrastructure cost ₹0, subject to quotas.
