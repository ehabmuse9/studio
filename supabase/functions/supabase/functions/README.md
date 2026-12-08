# TikTok login kit functions

`tiktok-auth-start`, `tiktok-auth-callback` and `tiktok-auth-token` read the app
credentials from Supabase Edge Function secrets, never from this repo and never
from the browser:

- `TIKTOK_CLIENT_KEY`
- `TIKTOK_CLIENT_SECRET`

The redirect URI they send is `https://ehabmuse9.github.io/studio/tiktok-callback.html`,
the static page in the site root that hands the code and state to the callback
function.

## Which credentials go in the secrets

While the app is unaudited it runs in Sandbox mode, and the sandbox has its own
credential pair. Use the sandbox pair, client key `sbaw7wr9zomplpg7eu` as of
2026-12-08, and register the redirect URI above in the sandbox Login Kit
configuration.

The production pair (`awttvzflbjjaegtn` as of the same date) does not work for an
unaudited app. Observed on 2026-12-08: TikTok's authorise endpoint refused it at
the sign-in screen with

    We couldn't log you in with TikTok. This might be because of the app settings.
    If you are a developer, correct the following: client_key

while the token endpoint accepted the same pair and answered "Authorization code
is expired" for a fake code. So a token endpoint reply is not proof that a pair
can authorise; only the authorise endpoint is.

Do not swap the secrets back to the production pair until the app is approved and
live, and then update the redirect URI registration in the same mode.

Only sandbox target users (up to 10, added under Sandbox settings, Target users,
then Apply changes) can complete the login while the app is unaudited.
