Give each workspace or project a colored border or stripe so you can tell open Paseo windows apart. Choose colors in **Settings → Plugins → HueFrame**. The app theme and native title bar stay unchanged.

Colors are saved on the Paseo host. Devices connected to the same host share them, and open windows update without a reload. Everyone who uses the host sees the same colors, and colors do not sync between different hosts.

HueFrame works on desktop and web. Each browser keeps a copy of the colors, so borders still appear while the host is offline. Saving or resetting a color needs a connection to the host. Removing the plugin deletes the colors saved on the host.

When a device first connects after an update from version 0.3.2 or earlier, HueFrame adds its existing colors to the host. If both have a color for the same workspace or project, the host's color is used. If you used Paseo Peacock, disable it first. HueFrame copies its saved colors once on the same origin and leaves the originals in place.
