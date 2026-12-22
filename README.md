# Hayat Grand dashboard

Static site, no build step: `index.html`, `app.js`, `style.css`, `supabase.js`.

- **Staff** sign in with email and password. Every change saves to the Supabase database. Changes made while offline wait in the browser and are sent when the connection is back.
- **Demo**: press "Open the demo with sample data instead" on the sign-in page. No password needed. The sample data stays in the browser.
- **Database rules**: `database/safety-rules.sql` stops double bookings and limits deleting to admins. Publish the new `app.js` first, then run it once in the Supabase SQL editor.
