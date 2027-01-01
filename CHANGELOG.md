# Changelog

## [1.9.0](https://github.com/jmoyers14/zenvend/compare/v1.8.1...v1.9.0) (2027-01-01)


### Features

* import sales exported from Seed Live, and retry failed ones ([#140](https://github.com/jmoyers14/zenvend/issues/140)) ([57a1e98](https://github.com/jmoyers14/zenvend/commit/57a1e98fd81951b24eec226719a585427ff90835))
* show what each slot should hold now on the machine page ([#139](https://github.com/jmoyers14/zenvend/issues/139)) ([25e0682](https://github.com/jmoyers14/zenvend/commit/25e06820c0e76b9ec7f57caf8f98bff180f02d98))


### Bug Fixes

* make the whole switch respond to clicks in Safari ([#142](https://github.com/jmoyers14/zenvend/issues/142)) ([a31b483](https://github.com/jmoyers14/zenvend/commit/a31b48364dcfb227177015b86885a0b516c70877))

## [1.8.1](https://github.com/jmoyers14/zenvend/compare/v1.8.0...v1.8.1) (2027-01-01)


### Bug Fixes

* let go of the right sales when two card reader links race ([#138](https://github.com/jmoyers14/zenvend/issues/138)) ([aced4c4](https://github.com/jmoyers14/zenvend/commit/aced4c4a7f5f7cfb9586ebb0e6634e5ad825e2e7))
* show a card reader link that failed partway, and let it be finished ([#136](https://github.com/jmoyers14/zenvend/issues/136)) ([6d3594a](https://github.com/jmoyers14/zenvend/commit/6d3594ae65c901d72115d618977b8169b017a6f8))

## [1.8.0](https://github.com/jmoyers14/zenvend/compare/v1.7.0...v1.8.0) (2027-01-01)


### Features

* email members when a card reader reports a sale ([#134](https://github.com/jmoyers14/zenvend/issues/134)) ([ecb7de8](https://github.com/jmoyers14/zenvend/commit/ecb7de870e7e036577d152833d1c7eb41785f831))

## [1.7.0](https://github.com/jmoyers14/zenvend/compare/v1.6.1...v1.7.0) (2027-01-01)


### Features

* link card readers to machines and match their codes to slots ([#131](https://github.com/jmoyers14/zenvend/issues/131)) ([9b39c37](https://github.com/jmoyers14/zenvend/commit/9b39c37548c9839a38c7032be59867e7199a1726))

## [1.6.1](https://github.com/jmoyers14/zenvend/compare/v1.6.0...v1.6.1) (2026-12-31)


### Bug Fixes

* **worker:** accept Seed Live's file name and transport test ([#129](https://github.com/jmoyers14/zenvend/issues/129)) ([7e91e5e](https://github.com/jmoyers14/zenvend/commit/7e91e5e6ed11dc1ae5389941085c360ad9f812ca))

## [1.6.0](https://github.com/jmoyers14/zenvend/compare/v1.5.0...v1.6.0) (2026-12-31)


### Features

* receive Seed Live card reader sales on the worker ([#128](https://github.com/jmoyers14/zenvend/issues/128)) ([e27118b](https://github.com/jmoyers14/zenvend/commit/e27118b87fd30b51390e0875ce351b5a875e15d4))
* **web:** link best-sellers product names to the product page ([#125](https://github.com/jmoyers14/zenvend/issues/125)) ([a3c64a6](https://github.com/jmoyers14/zenvend/commit/a3c64a668cf2f08569d4ded43e8ebeaa6eb965a0))

## [1.5.0](https://github.com/jmoyers14/zenvend/compare/v1.4.0...v1.5.0) (2026-12-17)


### Features

* product performance tab with per-product pace and boxes per 30 days ([#122](https://github.com/jmoyers14/zenvend/issues/122)) ([48b7aef](https://github.com/jmoyers14/zenvend/commit/48b7aef80804a916e5cb8d9aff902faed3a5ebdc))

## [1.4.0](https://github.com/jmoyers14/zenvend/compare/v1.3.0...v1.4.0) (2026-12-15)


### Features

* **api:** business_pnl MCP tool for the whole business's P&L in one call ([#117](https://github.com/jmoyers14/zenvend/issues/117)) ([50a3c01](https://github.com/jmoyers14/zenvend/commit/50a3c019ee99fcfbee6c404093ac11730d8e8a00))

## [1.3.0](https://github.com/jmoyers14/zenvend/compare/v1.2.0...v1.3.0) (2026-12-08)


### Features

* **api:** inventory reports that freeze at finish, with the report flow and CSV ([#115](https://github.com/jmoyers14/zenvend/issues/115)) ([665bf4c](https://github.com/jmoyers14/zenvend/commit/665bf4cf4276fb627b851d17597140bde8538c59))
* **api:** machine inventory value and MCP inventory_value/visit_detail ([#110](https://github.com/jmoyers14/zenvend/issues/110)) ([970e601](https://github.com/jmoyers14/zenvend/commit/970e6017318e96bb7a0634946b0c22ba503527ec))
* **api:** storage counts, counted into inventory value, with the Inventory tab ([#114](https://github.com/jmoyers14/zenvend/issues/114)) ([2b0ee27](https://github.com/jmoyers14/zenvend/commit/2b0ee2762ae5c302c4e9c32d55223b521568a3b1))
* **ios:** products list and detail for use in the field ([#109](https://github.com/jmoyers14/zenvend/issues/109)) ([923b657](https://github.com/jmoyers14/zenvend/commit/923b6574afa751724a70321f3e21e16148c868ef))


### Bug Fixes

* **api:** warn about a slot skipped on more than one visit in inventory value ([#112](https://github.com/jmoyers14/zenvend/issues/112)) ([22a5985](https://github.com/jmoyers14/zenvend/commit/22a5985af0838eb900ba86be47f081457218b574))
* **ios:** products review fixes ([#113](https://github.com/jmoyers14/zenvend/issues/113)) ([689c63f](https://github.com/jmoyers14/zenvend/commit/689c63f44dfc2c473a606816b15460a0cb1899d6))

## [1.2.0](https://github.com/jmoyers14/zenvend/compare/v1.1.1...v1.2.0) (2026-12-05)


### Features

* product detail with machines and purchase history ([#107](https://github.com/jmoyers14/zenvend/issues/107)) ([2255230](https://github.com/jmoyers14/zenvend/commit/22552301469d84576e4a5b48ad422b497310c273))

## [1.1.1](https://github.com/jmoyers14/zenvend/compare/v1.1.0...v1.1.1) (2026-12-04)


### Bug Fixes

* **api:** read a YYYY-MM-DD range as whole local days ([#104](https://github.com/jmoyers14/zenvend/issues/104)) ([8dac722](https://github.com/jmoyers14/zenvend/commit/8dac7227514da2c14828d3df0aea31a401648811))
* **api:** tell sold 0 apart from not measured in machine_pnl ([#105](https://github.com/jmoyers14/zenvend/issues/105)) ([abe2932](https://github.com/jmoyers14/zenvend/commit/abe293239a9736c37299ff625a2cf292c84aae7e))

## [1.1.0](https://github.com/jmoyers14/zenvend/compare/v1.0.0...v1.1.0) (2026-12-03)


### Features

* average cost and real machine prices on the Products list ([#98](https://github.com/jmoyers14/zenvend/issues/98)) ([47cc928](https://github.com/jmoyers14/zenvend/commit/47cc928a5c69cb75352f9fe82c705a3f834dc37e))


### Bug Fixes

* **api:** let machines with the same name be looked up ([#103](https://github.com/jmoyers14/zenvend/issues/103)) ([ac9315d](https://github.com/jmoyers14/zenvend/commit/ac9315da7325f3dbafef04c153f63e676e0ceb45))
* **web:** let a product counted at 0 be taken out of its slot ([#102](https://github.com/jmoyers14/zenvend/issues/102)) ([2ac3bd2](https://github.com/jmoyers14/zenvend/commit/2ac3bd289873232470d0990af33368670063df2b))

## [1.0.0](https://github.com/jmoyers14/zenvend/compare/v0.18.1...v1.0.0) (2026-12-01)


### ⚠ BREAKING CHANGES

* the product DTO and create/update input replace `upc` with `barcodes`. Builds older than this one can't read the catalog; raise IOS_MINIMUM_BUILD when it ships.

### Features

* products hold a list of barcodes ([#96](https://github.com/jmoyers14/zenvend/issues/96)) ([3a409c1](https://github.com/jmoyers14/zenvend/commit/3a409c149eb9d74ad7bbb2d9cc5a4e8ab0531e8f))

## [0.18.1](https://github.com/jmoyers14/zenvend/compare/v0.18.0...v0.18.1) (2026-11-29)


### Bug Fixes

* **ios:** tolerate unknown enum values on the read path ([#92](https://github.com/jmoyers14/zenvend/issues/92)) ([bdbf4e0](https://github.com/jmoyers14/zenvend/commit/bdbf4e017d255142e7d90c5fd12e5d66e8bf9030))

## [0.18.0](https://github.com/jmoyers14/zenvend/compare/v0.17.0...v0.18.0) (2026-11-25)


### Features

* **ios:** wire the forced-update wall ([#87](https://github.com/jmoyers14/zenvend/issues/87)) ([a2651e6](https://github.com/jmoyers14/zenvend/commit/a2651e67a66556e26c32d7ef4c4faebb360098da))


### Bug Fixes

* **api:** point the default update url at a real App Store listing ([#91](https://github.com/jmoyers14/zenvend/issues/91)) ([787acd7](https://github.com/jmoyers14/zenvend/commit/787acd7348202b341d79b825d901b4bdbeacde3f))
* **deploy:** keep the iOS support floor across api deploys ([#90](https://github.com/jmoyers14/zenvend/issues/90)) ([b2e707f](https://github.com/jmoyers14/zenvend/commit/b2e707f16dbc87ed345fe58778eebc66533c0ccd))
* **ios:** integer build numbers so release builds can be walled ([#89](https://github.com/jmoyers14/zenvend/issues/89)) ([e8173d4](https://github.com/jmoyers14/zenvend/commit/e8173d4bb4a723c4d4abe34924341a7ba54dbf6a))

## [0.17.0](https://github.com/jmoyers14/zenvend/compare/v0.16.0...v0.17.0) (2026-11-24)


### Features

* **ios:** upload Release builds to TestFlight ([#77](https://github.com/jmoyers14/zenvend/issues/77)) ([92a1df9](https://github.com/jmoyers14/zenvend/commit/92a1df94f2ef11c566f8b29b78964cbb7a74dfdf))
* show the exact spend total for the purchases date range ([#82](https://github.com/jmoyers14/zenvend/issues/82)) ([809736b](https://github.com/jmoyers14/zenvend/commit/809736baa9737bcb8d77f0058c6970349c8dbac4))
* **web:** ask how many before why on a pull, and bullet slot tooltips ([#85](https://github.com/jmoyers14/zenvend/issues/85)) ([b05c64b](https://github.com/jmoyers14/zenvend/commit/b05c64b661d4bff074b24efe10498dbb2f92b9c7))
* **web:** searchable product picker and full-width name in the new-case form ([#83](https://github.com/jmoyers14/zenvend/issues/83)) ([9e07ba7](https://github.com/jmoyers14/zenvend/commit/9e07ba7a1c7b4ddccf598d420419c8430fc0d3a7))
* **web:** show the restock slot as one row per product ([#81](https://github.com/jmoyers14/zenvend/issues/81)) ([24bb854](https://github.com/jmoyers14/zenvend/commit/24bb8547c4234daa2fac32d30d0a0d4e9dd35d4a))


### Bug Fixes

* **ci:** make the testflight workflow parse ([#79](https://github.com/jmoyers14/zenvend/issues/79)) ([865fc5a](https://github.com/jmoyers14/zenvend/commit/865fc5a42a8d5e4bf2fc18890f68f5b339bacc5b))
* **ios:** skip plugin trust prompts when archiving for TestFlight ([#80](https://github.com/jmoyers14/zenvend/issues/80)) ([6b63be8](https://github.com/jmoyers14/zenvend/commit/6b63be8a9249ce46d000941ba4bf5455acbcc423))
* **web:** stop password managers flagging every input ([#84](https://github.com/jmoyers14/zenvend/issues/84)) ([13b6b21](https://github.com/jmoyers14/zenvend/commit/13b6b216674f73120a834c00eedc9f7298bdee28))

## [0.16.0](https://github.com/jmoyers14/zenvend/compare/v0.15.0...v0.16.0) (2026-11-15)


### Features

* **deploy:** turn on the MCP endpoint in production ([#75](https://github.com/jmoyers14/zenvend/issues/75)) ([f401a57](https://github.com/jmoyers14/zenvend/commit/f401a573cf8a21b563342ac30540ab6039438e65))


### Bug Fixes

* **ios:** stop install-production dying with exit 141 ([#73](https://github.com/jmoyers14/zenvend/issues/73)) ([fb19a47](https://github.com/jmoyers14/zenvend/commit/fb19a47edbc22ba3c78ef349c7d726e7651995fb))

## [0.15.0](https://github.com/jmoyers14/zenvend/compare/v0.14.0...v0.15.0) (2026-11-14)


### Features

* stand up the zenvend production stack ([#71](https://github.com/jmoyers14/zenvend/issues/71)) ([bd42575](https://github.com/jmoyers14/zenvend/commit/bd425753798b6434c8ac28e20a175455235d94d4))

## [0.14.0](https://github.com/jmoyers14/vendpire/compare/v0.13.0...v0.14.0) (2026-11-14)


### Miscellaneous

* release the Zenvend rename ([#69](https://github.com/jmoyers14/vendpire/issues/69)) ([5c02c86](https://github.com/jmoyers14/vendpire/commit/5c02c8643b36916a449d87f7d7b46cd2a2e8b556))

## [0.13.0](https://github.com/jmoyers14/vendpire/compare/v0.12.0...v0.13.0) (2026-11-14)


### Features

* **api:** read-only MCP endpoint for AI assistants over Clerk OAuth ([#66](https://github.com/jmoyers14/vendpire/issues/66)) ([691e304](https://github.com/jmoyers14/vendpire/commit/691e3049a8ce4291b5d3d6e488881765cd98a181))

## [0.12.0](https://github.com/jmoyers14/vendpire/compare/v0.11.0...v0.12.0) (2026-11-13)


### Features

* **web:** group the machine list by location ([#64](https://github.com/jmoyers14/vendpire/issues/64)) ([c9b6c2a](https://github.com/jmoyers14/vendpire/commit/c9b6c2a2f035aade630220c2fb7decf488e1776e))

## [0.11.0](https://github.com/jmoyers14/vendpire/compare/v0.10.0...v0.11.0) (2026-11-13)


### Features

* **web:** add Lagoon design tokens and shared components ([#52](https://github.com/jmoyers14/vendpire/issues/52)) ([d569448](https://github.com/jmoyers14/vendpire/commit/d56944887c7e86d188bdf43f8ae7fa51c9d40617))
* **web:** rebuild edit product on the lagoon components ([#54](https://github.com/jmoyers14/vendpire/issues/54)) ([ff84301](https://github.com/jmoyers14/vendpire/commit/ff84301aada2b9c1c65dfa4d5843df9c5e883d11))
* **web:** rebuild locations on the lagoon components ([#57](https://github.com/jmoyers14/vendpire/issues/57)) ([517ace4](https://github.com/jmoyers14/vendpire/commit/517ace4d43d3d6ab64b224220e5f468040a12a8a))
* **web:** rebuild log purchase on the lagoon components ([#55](https://github.com/jmoyers14/vendpire/issues/55)) ([e36b5a8](https://github.com/jmoyers14/vendpire/commit/e36b5a86d053d50cc6da8cde02bfaf626a96cd57))
* **web:** rebuild log visit on the lagoon components ([#53](https://github.com/jmoyers14/vendpire/issues/53)) ([e68f44c](https://github.com/jmoyers14/vendpire/commit/e68f44ce2d6e693cbae3b3b8b665a4bd57705262))
* **web:** rebuild machine templates on the lagoon components ([#59](https://github.com/jmoyers14/vendpire/issues/59)) ([51fb866](https://github.com/jmoyers14/vendpire/commit/51fb8668252fa0ec3e9eaf730e0e7a40b9940959))
* **web:** rebuild machines list and edit machine on the lagoon components ([#58](https://github.com/jmoyers14/vendpire/issues/58)) ([d1b9af3](https://github.com/jmoyers14/vendpire/commit/d1b9af3e5a2cbaf905d9c0f12e80a867ef8dcef6))
* **web:** rebuild planogram and visit history on the lagoon components ([#60](https://github.com/jmoyers14/vendpire/issues/60)) ([f35a140](https://github.com/jmoyers14/vendpire/commit/f35a140accacfebbce5c73b22abde49a2ecae136))
* **web:** rebuild the dashboard on the lagoon components ([#62](https://github.com/jmoyers14/vendpire/issues/62)) ([9a8194c](https://github.com/jmoyers14/vendpire/commit/9a8194c61691ba6b492089ef7865ccbd761ff996))
* **web:** rebuild the products list on the lagoon components ([#56](https://github.com/jmoyers14/vendpire/issues/56)) ([b9e6688](https://github.com/jmoyers14/vendpire/commit/b9e6688d1cac85fa4018e5164aede92ae01bdc6c))
* **web:** rebuild the purchases list on the lagoon components ([#61](https://github.com/jmoyers14/vendpire/issues/61)) ([bf0f3d9](https://github.com/jmoyers14/vendpire/commit/bf0f3d9d3dc7eb6bcd4b39d75b1839ac2c890d3c))
* **web:** record moves, swaps, pulls and reprices in a Count · Restock · Review visit form ([#50](https://github.com/jmoyers14/vendpire/issues/50)) ([aadc280](https://github.com/jmoyers14/vendpire/commit/aadc280f21429c7de63b62ae3fda1f1c4682fddf))

## [0.10.0](https://github.com/jmoyers14/vendpire/compare/v0.9.0...v0.10.0) (2026-11-09)


### Features

* monthly sales and gross profit sheet on the dashboard ([#48](https://github.com/jmoyers14/vendpire/issues/48)) ([bf0335d](https://github.com/jmoyers14/vendpire/commit/bf0335d3da0d8eff1f7f599481f5e62176c54527))

## [0.9.0](https://github.com/jmoyers14/vendpire/compare/v0.8.0...v0.9.0) (2026-11-09)


### Features

* mixed slots on the web ([#46](https://github.com/jmoyers14/vendpire/issues/46)) ([aac789c](https://github.com/jmoyers14/vendpire/commit/aac789c355a515376fdc97e29fded89624964b8d))


### Bug Fixes

* **ios:** new case fields reset on blur; save returns to Locations ([#44](https://github.com/jmoyers14/vendpire/issues/44)) ([a62fefa](https://github.com/jmoyers14/vendpire/commit/a62fefac88248aa88778c86ae7bd6ba5bb20a59a))

## [0.8.0](https://github.com/jmoyers14/vendpire/compare/v0.7.0...v0.8.0) (2026-11-05)


### Features

* **ios:** enter each receipt line as it's scanned ([#42](https://github.com/jmoyers14/vendpire/issues/42)) ([d5c1795](https://github.com/jmoyers14/vendpire/commit/d5c1795955c1dab5158ae3ca140887aefd440daa))
* **ios:** install dev and staging builds side by side ([#43](https://github.com/jmoyers14/vendpire/issues/43)) ([999a223](https://github.com/jmoyers14/vendpire/commit/999a223bddb2b9ef2034e379143c3b3d5c5c0ef4))
* **ios:** lagoon theme and purchase flow redesign ([#41](https://github.com/jmoyers14/vendpire/issues/41)) ([6286c0d](https://github.com/jmoyers14/vendpire/commit/6286c0ddc9c33ea43ad084d8f3d16b7f5272336e))
* **ios:** purchase logging with a barcode scanner ([#39](https://github.com/jmoyers14/vendpire/issues/39)) ([1e6e34d](https://github.com/jmoyers14/vendpire/commit/1e6e34d52eae21e358070f5b01ae67cf6199568b))

## [0.7.0](https://github.com/jmoyers14/vendpire/compare/v0.6.0...v0.7.0) (2026-10-30)


### Features

* **web:** planogram drafts, machine name, and product search ([#37](https://github.com/jmoyers14/vendpire/issues/37)) ([34704fc](https://github.com/jmoyers14/vendpire/commit/34704fc74a2a7819226fc84f7ed0b13d16a96e56))

## [0.6.0](https://github.com/jmoyers14/vendpire/compare/v0.5.0...v0.6.0) (2026-10-29)


### Features

* release visit capture and suggested sell price ([#30](https://github.com/jmoyers14/vendpire/issues/30)-[#33](https://github.com/jmoyers14/vendpire/issues/33)) ([#35](https://github.com/jmoyers14/vendpire/issues/35)) ([ae70b4c](https://github.com/jmoyers14/vendpire/commit/ae70b4c4a489b35309ff9112c461bef5eb2c4f32))

## [0.5.0](https://github.com/jmoyers14/vendpire/compare/v0.4.0...v0.5.0) (2026-10-26)


### Features

* **ios:** fill the mirror from /api/v1 (Phase 7) ([#25](https://github.com/jmoyers14/vendpire/issues/25)) ([2a302bf](https://github.com/jmoyers14/vendpire/commit/2a302bfe9aa2b1373267911fb30a78c9f207b961))

## [0.4.0](https://github.com/jmoyers14/vendpire/compare/v0.3.0...v0.4.0) (2026-10-22)


### Features

* **api:** gate stale iOS clients behind a server-owned build floor ([#18](https://github.com/jmoyers14/vendpire/issues/18)) ([77419fb](https://github.com/jmoyers14/vendpire/commit/77419fb0614364032f64d5e577945cb1a441edc8))
* **api:** REST/OpenAPI surface at /api/v1 ([#22](https://github.com/jmoyers14/vendpire/issues/22)) ([f2d1050](https://github.com/jmoyers14/vendpire/commit/f2d1050df5db38e5931b8f980bda406730fcbb19))
* **ios:** add a placeholder app icon ([#23](https://github.com/jmoyers14/vendpire/issues/23)) ([67c3f13](https://github.com/jmoyers14/vendpire/commit/67c3f13e805b1809ae6fd7413042c2a3c10e0238))
* **ios:** fixture-backed store and navigation skeleton ([#19](https://github.com/jmoyers14/vendpire/issues/19)) ([d08f579](https://github.com/jmoyers14/vendpire/commit/d08f579ece617579536de240dc9c91ff13959977))
* **ios:** lock the app on the device owner, and send a fresh install to sign-in ([#21](https://github.com/jmoyers14/vendpire/issues/21)) ([c778077](https://github.com/jmoyers14/vendpire/commit/c778077b4c0ee692ad3a9028a26125bfe027cb4e))
* **ios:** update wall and GTIN normalization ([#20](https://github.com/jmoyers14/vendpire/issues/20)) ([20d258f](https://github.com/jmoyers14/vendpire/commit/20d258fffeedf95a7aa4758d7d1d0b89f29e488b))
* store document relationships as ObjectId refs ([#16](https://github.com/jmoyers14/vendpire/issues/16)) ([d36c3c8](https://github.com/jmoyers14/vendpire/commit/d36c3c81013f27df65d1485125c35f638f0dcf2d))
* **web:** give organization management a home at /settings ([#24](https://github.com/jmoyers14/vendpire/issues/24)) ([1c4edc3](https://github.com/jmoyers14/vendpire/commit/1c4edc31a0c194b7f76f213839f35007d66b7ddd))

## [0.3.0](https://github.com/jmoyers14/vendpire/compare/v0.2.0...v0.3.0) (2026-10-18)


### Features

* expiration date tracking — one best-by date per slot ([55ac0ea](https://github.com/jmoyers14/vendpire/commit/55ac0ea36473335e2e8b015f63f6a7e730caef7e))


### Bug Fixes

* **api:** make the expiry report deterministic and stop dropping unknown products ([83edec5](https://github.com/jmoyers14/vendpire/commit/83edec511010c26fcf6cd1128364ae4e61d93e12))
* **ci:** make the deploy actually reachable and runnable ([#15](https://github.com/jmoyers14/vendpire/issues/15)) ([bfe8a83](https://github.com/jmoyers14/vendpire/commit/bfe8a83ba6f4487c845a44a576dde45f5c2bca10))

## [0.2.0](https://github.com/jmoyers14/vendpire/compare/v0.1.0...v0.2.0) (2026-10-18)


### Features

* accept Clerk webhooks to mirror users and organizations ([d758a55](https://github.com/jmoyers14/vendpire/commit/d758a554d42769de463ac48bf0030777c4caea42))
* add GCP Cloud Run deploy pipeline ([1505386](https://github.com/jmoyers14/vendpire/commit/1505386fa8ad3380d478234d347d02784e28646d))
* **api:** add planograms.listCurrentByOrg ([446677f](https://github.com/jmoyers14/vendpire/commit/446677f22a24e9caaebdb7d96e9140f111379a2d))
* **api:** add the visit service and the visits tRPC router ([55bde4e](https://github.com/jmoyers14/vendpire/commit/55bde4e373dc4b8113c980801d27dc85a58f482b))
* **api:** Phase 4 — visit service and visits router ([b220a32](https://github.com/jmoyers14/vendpire/commit/b220a32ef1902a9e6e6905442bc0b241308c0cbe))
* catalog text search on the product form ([2f22256](https://github.com/jmoyers14/vendpire/commit/2f22256fa7f278424daecadf1c65e2bcb2bb9b3d))
* **ci:** add a script to set the Actions secrets from local .env files ([9c22ca5](https://github.com/jmoyers14/vendpire/commit/9c22ca5e1a7c133e5cb7a4b6696bfe4bde9b9677))
* data model and desk CRUD for locations, machines, products, planograms, purchases ([0f29eaa](https://github.com/jmoyers14/vendpire/commit/0f29eaa255d3fd3111ff76ab755fb2b0cc3abdb3))
* **domain:** derive sold units, COGS, and profit from visit counts ([896be76](https://github.com/jmoyers14/vendpire/commit/896be7618fd1f292b3ec7a40c1c2b024efef81fb))
* **domain:** derive sold units, COGS, and profit from visit counts ([c743bd9](https://github.com/jmoyers14/vendpire/commit/c743bd905d536cf4e38e6addc7760e2e5b6dd2ea))
* **domain:** export the single-visit observation check ([86d32cb](https://github.com/jmoyers14/vendpire/commit/86d32cb2aa0c8bfa66177b2a23fe6a80394a5a3a))
* draw the slot grid as a machine face ([d90d37f](https://github.com/jmoyers14/vendpire/commit/d90d37f64993bc8fdf0eeadf3aa187ecd9567f49))
* Google Places address autocomplete for locations ([cf9b522](https://github.com/jmoyers14/vendpire/commit/cf9b52233aa265149a18de387d35902a7d02b916))
* GTIN normalization and first-class packs ([63a2720](https://github.com/jmoyers14/vendpire/commit/63a272011305681f67447c583fbbc4075d72e5c4))
* **ios:** add build configuration and the Clerk SDK ([4213553](https://github.com/jmoyers14/vendpire/commit/4213553ecfb0a8848212ff03465deb287182dd40))
* **ios:** add Clerk sign-in and the session-token claim probe ([c279262](https://github.com/jmoyers14/vendpire/commit/c2792627c1c188d7a45190cf04ba4005db4dab1a))
* **ios:** add the SwiftData models for the device mirror ([b7f44bf](https://github.com/jmoyers14/vendpire/commit/b7f44bf569537b00b255866773e11762271d6fe3))
* **ios:** scaffold the native iOS app ([c881579](https://github.com/jmoyers14/vendpire/commit/c8815792b5d929902f827c1966e36d66559b8e7b))
* **ios:** scaffold the native iOS app with Clerk auth and the SwiftData mirror ([97bdba5](https://github.com/jmoyers14/vendpire/commit/97bdba5052f6358cdef98a8add881cda75c96956))
* machine slot layout stored as shelves; planogram face view ([344ba86](https://github.com/jmoyers14/vendpire/commit/344ba8614be8f64c49946b7a7a85472762818836))
* manual slot entry renders the machine face too ([11ae13b](https://github.com/jmoyers14/vendpire/commit/11ae13b3c2751af380c077fde57f30042ef07d9c))
* paginate purchases with a keyset cursor, add catalog search ([cd0df64](https://github.com/jmoyers14/vendpire/commit/cd0df643c39195b6726061ce1a19b8d252751a20))
* per-shelf slot numbering rules (start + step) ([db83d6a](https://github.com/jmoyers14/vendpire/commit/db83d6a259eae8113580f70665adb0ea444c1b48))
* planogram editor on the machine face ([2b215b6](https://github.com/jmoyers14/vendpire/commit/2b215b695e76978fb707938b5ed784d239bf83c9))
* **platform:** add deleted-tolerant reference reads ([a16a2ad](https://github.com/jmoyers14/vendpire/commit/a16a2ad7f49d8b147a452cf9249c8d078befca72))
* **platform:** add webhook verification, task queue, and identity mirrors ([83b4994](https://github.com/jmoyers14/vendpire/commit/83b4994c9913d3965cdd55683da124d5c633ddf9))
* **platform:** give purchases a client idempotency key ([4367b1b](https://github.com/jmoyers14/vendpire/commit/4367b1ba27c955a71b9ac23cb87f076eef48bc87))
* **platform:** persist visits with an append-only repository ([976ebcd](https://github.com/jmoyers14/vendpire/commit/976ebcd507b942d46fcfe23bb910307e49e577cf))
* **platform:** Phase 3 — visit persistence ([591a948](https://github.com/jmoyers14/vendpire/commit/591a9484414ed7fb2c38014c85b47ddbd168525c))
* **platform:** read all-time purchase lines for the cost basis ([f13e3ef](https://github.com/jmoyers14/vendpire/commit/f13e3efbb167619dceb6c0b5c4a0df556d9848c1))
* product catalog lookup and images via Open Food Facts ([37065cd](https://github.com/jmoyers14/vendpire/commit/37065cdb156340e2c5a5b77ddb1ff85b65b7a86c))
* **purchases:** paginate the list with a keyset cursor and date filter ([8b7414a](https://github.com/jmoyers14/vendpire/commit/8b7414a7c5cf12dfe4f9f303f60a7ffe45a5a1d0))
* require clientRequestId on purchases ([217d367](https://github.com/jmoyers14/vendpire/commit/217d3678dd66bbe829de35bf513f7b4368ce35f7))
* scaffold vendpire monorepo with e2e test harness ([ad394f8](https://github.com/jmoyers14/vendpire/commit/ad394f88283d2134ae0f69ff71afdeead051d1b1))
* scan-first purchase entry with a single barcode input ([1c69b78](https://github.com/jmoyers14/vendpire/commit/1c69b7885c33096dc41d9a650bf0338ec9096d6d))
* slot grid generator on the machine form ([ebdeda7](https://github.com/jmoyers14/vendpire/commit/ebdeda797da115f6a8af21ce1ba6e027340a44c2))
* **web:** add search to the products and packs tables ([8efe02b](https://github.com/jmoyers14/vendpire/commit/8efe02bf0d59062fdd4fab01eed4b20f6dbde78b))
* **web:** add visit entry, history and P&L ([f147e74](https://github.com/jmoyers14/vendpire/commit/f147e74f3ac5d9ef95aab5007d283e6f88ef3d5c))
* **web:** add visit entry, history and P&L ([1700d80](https://github.com/jmoyers14/vendpire/commit/1700d80fd1dfd5164b47b4bdac20938d7c1d7a20))
* **worker:** add worker service for Clerk webhook ingestion ([275589c](https://github.com/jmoyers14/vendpire/commit/275589cd038731e20e1cf902a17e156adec5c0df))


### Bug Fixes

* case barcodes are packagings, not the product upc ([30a6e69](https://github.com/jmoyers14/vendpire/commit/30a6e69c0190d5b37d574cd5bbaef81b9a720b2e))
* **ci:** retry IAM bindings while a new service account propagates ([98ae3ac](https://github.com/jmoyers14/vendpire/commit/98ae3acfbe04b7b294959edb02d8020e7688bb41))
* **ci:** scope deploy secrets to the staging environment, not the repository ([f827909](https://github.com/jmoyers14/vendpire/commit/f827909dc65063e2a86a7fcc852eac659ebb2b54))
* **deploy:** label the stack staging, not production ([2aaa4cf](https://github.com/jmoyers14/vendpire/commit/2aaa4cf3a6ef378e2f8f03c5de73de3da1f60b43))
* disable gcloud prompts in deploy ([8e93e60](https://github.com/jmoyers14/vendpire/commit/8e93e608ff3acb1d05b8d7812b91da697d5b6cd9))
* **e2e:** fall back to the Clerk placeholder on an empty key, not just a unset one ([d5da36f](https://github.com/jmoyers14/vendpire/commit/d5da36f4918f68229454330562c273b644ad3972))
* **ios:** dismiss sign-in on success and report activation honestly ([a9778b3](https://github.com/jmoyers14/vendpire/commit/a9778b346538deb942825ac9e634d2b2e167e7bf))
* merge env vars in deploy instead of replacing ([c67c90b](https://github.com/jmoyers14/vendpire/commit/c67c90b0b1489ef1be5065b10a06114d076a0432))
* try stripped leading zero in catalog barcode lookup; import scripts ([78cbdbc](https://github.com/jmoyers14/vendpire/commit/78cbdbc015b3f453fc48714c0404fe1e6c7682e8))
