# PictureTime

Two-person photo booth. React + Vite on the front end, Supabase for sign-in, database and realtime.

## 1. Supabase (once)

1. Create a project at supabase.com.
2. SQL Editor → New query → paste `supabase/schema.sql` → Run. Run it once.
3. Authentication → Sign In / Providers → turn on **Anonymous sign-ins**.
4. Project Settings → API → copy the Project URL and the `anon` public key.

## 2. Run locally

```
cp .env.example .env.local     # fill in the two values
npm install
npm run dev                    # http://localhost:5173
```

The camera needs `https` or `localhost`.

## 3. GitHub and Vercel

```
git init
git add .
git commit -m "PictureTime"
git branch -M main
git remote add origin https://github.com/<you>/my-picture-booth.git
git push -u origin main
```

Vercel → Add New → Project → import `my-picture-booth` → Environment Variables: add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` → Deploy.

## 4. Test with two phones

1. Phone A: open the site → **Create** a folder → **Create invite link** → send the link to Phone B.
2. Phone B: open the link. Both phones show "Connected". A is on the left, B on the right.
3. Both: tap **Camera**, tap a frame on your own side, press the shutter.

deployed on git 

## Known limits

- Photos are stored in the database as base64 text. Fine for a few strips. Move to Supabase Storage later.
- Accounts are anonymous and live in the browser that joined. Clearing browser data loses access. Later you can attach an email to the account.
- Live view is 320×240 at about 5 frames a second.
- If live view never connects, check the `realtime.messages` policies at the bottom of `schema.sql` first.
