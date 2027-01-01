# App Store listing

The listing for the Tiny Chess iOS app, and the script that copies it to App Store Connect through the public API.

- `metadata.json`: names, URLs, categories, age rating answers, price, availability and screenshot sets
- `description.txt` and `review-notes.txt`
- `screenshots/`: PNG or JPEG files uploaded in file name order. `APP_IPHONE_61` is the 6.3-inch iPhone size and `APP_IPAD_PRO_3GEN_129` the 13-inch iPad size. `npm run assets:store` regenerates them.

| | |
| --- | --- |
| App Store name | Tiny Chess Tutor |
| Home Screen name | Tiny Chess (`CFBundleDisplayName` in `ios/TinyChess/Info.plist`) |
| Apple ID | [6854939696](https://appstoreconnect.apple.com/apps/6854939696) |
| Bundle ID | `site.tido.tinychess` |
| SKU | `tinychess-ios` |
| Team ID | `9LTM5ZDPNS` |

The bundle ID, Apple ID and version come from `ios/Config/App.xcconfig`. The script looks the app up by that bundle ID on every run and stops if its Apple ID differs.

Expected age rating: **4+**. App Privacy: **Data Not Collected**. Content rights: `USES_THIRD_PARTY_CONTENT`, because the app bundles Stockfish.

The privacy policy and support pages live in `public/privacy/index.html` and `public/support/index.html` and are served with the website.

## Running it

Run the **App Store Connect** workflow from the Actions tab, or:

```bash
gh workflow run app-store-connect.yml -f mode=setup
gh workflow run app-store-connect.yml -f mode=fill
gh workflow run app-store-connect.yml -f mode=submit
```

| Mode | What it does |
| --- | --- |
| `setup` | Registers the bundle ID and creates the internal TestFlight group, which gets every build automatically, with the testers of the app named in `setup.testersFrom`. Then confirms that the expected tester is a member. |
| `fill` | Updates the listing, attaches the newest processed build and confirms that the TestFlight group can install it, assigning it if needed. Never submits. |
| `submit` | Attaches the build and sends the version to App Review. |
| `fill-and-submit` | Both, stopping before submission if a step failed. |

`setup.expectedTester` holds the SHA-256 of the lowercase address of the tester who must be in the group. Logs never show tester addresses.

`build_number` optionally picks a build, and `wait_minutes` waits for one to finish processing.

Every mode is safe to run again and writes only what differs. `setup` also runs on its own when a push to `main` changes the app identity or this automation, and before each TestFlight upload. The **iOS TestFlight** workflow uploads a build when a push to `main` changes the app. The run summary shows what changed, the age rating Apple calculated and any reason Apple refused the submission.

## First release checklist

1. Done: the repository secrets `ASC_API_KEY_ID`, `ASC_API_ISSUER_ID` and `ASC_API_KEY_P8_BASE64` are set.
2. Done: the app record exists on [App Store Connect](https://appstoreconnect.apple.com/apps/6854939696) with Apple ID `6854939696`, name `Tiny Chess Tutor`, bundle ID `site.tido.tinychess` in team `9LTM5ZDPNS` and SKU `tinychess-ios`.
3. Done: App Privacy is published as "No, we do not collect data from this app", with the privacy policy URL `https://chess.tido.site/privacy/`.
4. Merge to `main`. This triggers `setup`, which creates the TestFlight group, and the first TestFlight upload. To upload again, run `gh workflow run ios-testflight.yml`.
5. Check that `https://chess.tido.site/privacy/` and `https://chess.tido.site/support/` load.
6. Run `gh workflow run app-store-connect.yml -f mode=fill -f wait_minutes=20`.
7. When ready, run `submit`. The version is released automatically after approval.

To try the app on a Mac: `npm run ios` builds the bundle and opens the project in Xcode 27.2 or later.

## Secrets

`ASC_API_KEY_ID`, `ASC_API_ISSUER_ID` and `ASC_API_KEY_P8_BASE64` give API access. The review contact is copied at run time from the review details of the app named in `reviewContactFrom`. The optional `ASC_REVIEW_EMAIL` and `ASC_REVIEW_PHONE` (with country code) secrets override it. This repository is public, so keep those values out of these files.

## Done on the website

The public API can't create the app record, set the App Privacy answers, declare EU trader status (under Business) or fill in App Compliance forms.

## Checking changes

```bash
python3 app-store/asc.py check
python3 app-store/test_asc.py
```
