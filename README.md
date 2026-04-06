# EN Invoice Manager

Static HTML invoice/estimate manager. No backend, no database. Data stored in browser localStorage.

## Deploy to Vercel

1. Push this folder to a GitHub repo
2. Go to vercel.com → New Project → Import your repo
3. No build settings needed — it's pure static HTML
4. Deploy. Done.

## Files

- `index.html` — Dashboard (all documents)
- `clients.html` — Manage clients
- `editor.html` — Create/edit a document
- `preview.html` — Print-ready view (use browser Print → Save as PDF)
- `settings.html` — Your info + default terms

## Usage

1. Go to **Settings** first — fill in your info and default terms
2. Go to **Clients** — add Belfry Valuation (or any client)
3. Back on dashboard — click **+ Invoice** or **+ Estimate**
4. Select client, fill line items, hit **Preview & Print**
5. Browser: File → Print → Save as PDF

## Notes

- Data lives in your browser's localStorage — it will persist on the same device/browser
- Use **Settings → Export Data** to back up your data as JSON
- To move to a new device, export JSON, then manually restore if needed (future feature)
