# Shared guestbook

The production site uses Supabase to share approved reflections. Local previews use browser storage. To set up the backend for another deployment:

1. Create a Supabase project and note its project reference. Use Supabase CLI 3.7.0 and run `npx --yes supabase@3.7.0 login` in your own terminal, then complete sign-in in the browser. From the gallery directory, apply the migration with `npx --yes supabase@3.7.0 migration up --remote=<project-ref>`.
2. Create a managed Cloudflare Turnstile widget and allow the exhibition’s hostname. In the Supabase dashboard, set Edge Function secrets `TURNSTILE_SECRET_KEY` to the widget secret and `GUESTBOOK_ORIGINS` to the exact site origin (for example, `https://yserena60-yyy.github.io`, without a path or trailing slash). Separate multiple origins with commas. Keep secrets out of the repository and out of any folder served by the local preview.
3. From the gallery directory, deploy with `npx --yes supabase@3.7.0 functions deploy guestbook --remote=<project-ref> --no-verify-jwt --use-api`. The function uses the hosted runtime’s `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Keep that key out of the frontend.
4. In `../guestbook-config.js`, update the production origin, the deployed `https://<project-ref>.supabase.co/functions/v1/guestbook` endpoint and the widget’s public `turnstileSiteKey`. Rebuild and publish the gallery.
5. Post a test reflection on the published site. In the Supabase Table Editor, find it in `guestbook_reflections` and set `approved` to true. Reopen the guestbook to confirm it appears. Reject or remove an entry by deleting it or setting `approved` to false.

The function returns the latest 20 approved entries. Turnstile verifies submissions before insertion, and browser users cannot directly read or write the table. No exhibition account is required. Local preview notes are not uploaded.

The interface follows the exhibition language. The backend detects English or Chinese from the message itself, using the same detector as the local preview. Messages in other languages and messages the detector cannot identify stay in the original. In browsers with the built-in Translator API, visitors can request an English or Chinese translation when available. The original stays visible, and no cloud translation key is needed.
