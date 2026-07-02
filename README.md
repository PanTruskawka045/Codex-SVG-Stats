# Codex GitHub Status

Generate a GitHub-ready Codex usage card from your local Codex account usage data.

This project is a small Vercel API backed by Neon Postgres. It accepts usage data from the Codex CLI, stores the latest payload per user, and renders a public SVG card that can be embedded in a GitHub profile README or any Markdown page.

![Codex usage card example](docs/codex-usage-example.png)

## What It Provides

- `POST /api/codex-data` stores Codex usage data for the user attached to an API key.
- `GET /api/user-data?user=<uuid>` returns the stored JSON payload for a user.
- `GET /image/user-data?user=<uuid>` renders the usage payload as an SVG card.
- `daily-usage.ps1` reads local Codex usage through `codex app-server --stdio` and uploads it to the API.

## Requirements

- Node.js 18 or newer.
- A Vercel account.
- A Neon Postgres database, or another Postgres database compatible with Neon serverless.
- The Codex CLI installed locally if you want to upload your own usage data.

## Local Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create a local environment file:

   ```bash
   cp .env.local .env
   ```

3. Set `DATABASE_URL` in `.env` to your Postgres (Neon) connection string. If you're using Neon, just copy-paste the pooled connection string.

4. Apply the database schema from `migrations/001_create_database_schema.sql`.

5. Create one user UUID and API key in the database:

   ```sql
   INSERT INTO user_api_keys (user_uuid, api_key)
   VALUES ('00000000-0000-4000-8000-000000000000', 'replace-with-a-long-random-secret');
   ```

   Replace both values before using this in production.

6. Run the project locally with Vercel CLI:

   ```bash
   npx vercel dev
   ```

7. Check the API:

   ```bash
   curl http://localhost:3000/api
   ```

## Upload Usage Data

The included PowerShell script reads Codex usage from your local Codex CLI and sends it to `POST /api/codex-data`.

1. Edit `daily-usage.ps1` and replace:

   ```powershell
   INSERT YOUR API KEY HERE
   ```

   with the API key you inserted into `user_api_keys`.

2. Run the script:

   ```powershell
   .\daily-usage.ps1 -ApiUrl "http://localhost:3000/api/codex-data"
   ```

3. Open the SVG card:

   ```text
   http://localhost:3000/image/user-data?user=<your-user-uuid>
   ```

## Schedule Automatic Uploads

On Windows, you can create an hourly scheduled task that runs the uploader in the background. Update the paths first, then paste this into PowerShell:

```powershell
$wrapperPath = "D:\Codex\run-daily-usage-hidden.vbs"

@'
Set WshShell = CreateObject("WScript.Shell")
WshShell.Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""D:\Codex\daily-usage.ps1""", 0, False
'@ | Set-Content -Path $wrapperPath -Encoding ASCII

schtasks /Delete /TN "Codex Stats Uploader" /F 2>$null

schtasks /Create `
    /TN "Codex Stats Uploader" `
    /SC HOURLY `
    /MO 1 `
    /TR "wscript.exe `"$wrapperPath`"" `
    /F
```

For macOS, Linux, or other systems, do not use the PowerShell script directly unless you intentionally port it first. Use your platform's scheduler, such as cron, systemd timers, or launchd, and implement the same upload flow in a native script for your system. The important part is already shown in `daily-usage.ps1`: it starts `codex app-server --stdio`, calls the `account/usage/read` JSON-RPC method, and posts the returned JSON to `POST /api/codex-data` with your API key.

## Deploy To Vercel

1. Push this repository to GitHub, GitLab, or Bitbucket.

2. Create a Neon database:

   - Open the Neon dashboard.
   - Create a new project.
   - Copy the pooled connection string.
   - Keep it available as `DATABASE_URL`.

3. Run the migration in Neon:

   - Open the Neon SQL editor.
   - Paste the contents of `migrations/001_create_database_schema.sql`.
   - Run it.

4. Create your first user and API key:

   ```sql
   INSERT INTO user_api_keys (user_uuid, api_key)
   VALUES (gen_random_uuid(), 'replace-with-a-long-random-secret')
   RETURNING user_uuid;
   ```

   Save the returned `user_uuid`. You will use it in the image URL.

5. Import the repository in Vercel:

   - Go to the Vercel dashboard.
   - Click "Add New..." and choose "Project".
   - Select the repository.
   - Keep the default framework settings. This project uses Vercel Serverless Functions from the `api/` directory.

6. Add the environment variable:

   - Open the project settings in Vercel.
   - Go to "Environment Variables".
   - Add `DATABASE_URL` with your Neon connection string.
   - Enable it for Production, Preview, and Development as needed.

7. Deploy the project.

8. Confirm the API is live:

   ```bash
   curl https://your-vercel-domain.vercel.app/api
   ```

9. Upload your Codex usage to production:

   ```powershell
   .\daily-usage.ps1 -ApiUrl "https://your-vercel-domain.vercel.app/api/codex-data"
   ```

10. Embed the generated SVG in a GitHub README:

    ```md
    ![Codex usage](https://your-vercel-domain.vercel.app/image/user-data?user=<your-user-uuid>)
    ```

## Optional Avatar

The SVG endpoint can render an avatar if one is stored in the database or passed as a query parameter:

```text
https://your-vercel-domain.vercel.app/image/user-data?user=<your-user-uuid>&avatar=https://example.com/avatar.png
```

## Security Notes

- Keep API keys secret. Only `POST /api/codex-data` requires an API key.
- The generated SVG URL is public for anyone who knows the user UUID.
- Do not commit `.env`, `.env.local`, or real API keys.
