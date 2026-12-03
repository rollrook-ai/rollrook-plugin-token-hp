# rollrook-plugin-token-hp

Token HP shows what is left of your code agents' plan limits: a ticker rolling through the accounts along RollRook's footbar, and a panel in the dock with each limit's gauge, share left and countdown to its reset. It ships built into RollRook as `rollrook.token-hp`, and is open source as an example of a plugin that reads the `agents.read` data and spans two views.

![The Token HP panel in the dock: each code agent account with its limits, the share left and the countdown to each reset](screenshots/panel-light.png)

## Views

The footbar ticker rolls through the accounts, one at a time, with each limit's gauge, share left and time to its reset; clicking it opens the panel in the dock.

![The Token HP ticker along the footbar, in the light theme](screenshots/footbar-light.png)

![The Token HP ticker along the footbar, in the dark theme](screenshots/footbar-dark.png)

The panel lists every account at once, says whether its readings are live, and marks a limit that has run out.

![The Token HP panel in the dark theme](screenshots/panel-dark.png)

## Usage

    npm install
    npm run dev        # the views in a browser, against the SDK's mock host
    npm run build      # dist/, the plugin folder RollRook loads
    npm run pack       # rollrook.token-hp-1.0.0.rrplugin

It depends on [@rollrook-ai/sdk](https://github.com/rollrook-ai/rollrook-sdk) and its command line through `file:../rollrook-sdk/...`, so a checkout of the SDK must sit beside this one; once the SDK is published to npm, these become ordinary version ranges. The refresh and play icons are [Lucide](https://lucide.dev)'s (ISC).
