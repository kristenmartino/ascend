# Running Ascend
Use Node 22 and npm install, then npm test and npm run dev. Open http://localhost:3000. With neither environment variable set, local development stores jobs in this browser only. Use fictional records. There is no automatic migration. The npm prebuild and predev scripts create the Pages Router entry if absent.

## Shared pilot
Use a dedicated Supabase project. Run schema.sql once, disable public signups and provision each account separately. Add each authorized Auth UUID to public.members through the admin console. Both members can edit the entire pipeline. No admin key belongs in this app.

Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in Vercel. Use npm run build. Verify an unlisted test account cannot read or update the pipeline. Test two authorized sessions and a conflicting edit before importing real data. Refresh to load others' changes. Sign in again after reload or session expiry. Keep local preview records separate.

Current scope covers tracking only. Stages are manual. No submission, outreach, or automatic import runs.
