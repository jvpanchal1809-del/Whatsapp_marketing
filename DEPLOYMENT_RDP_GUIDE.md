# 🚀 Production Deployment Guide for campaigns.gitakshmi.com (Windows Server RDP)

This guide provides the complete setup instructions for running the **WhatsApp Business & Email Marketing Suite** on your live Windows RDP Server under **https://campaigns.gitakshmi.com**.

---

## 🌐 1. DNS Configuration (Domain Registrar / Cloudflare)

In your DNS provider (e.g., Cloudflare, GoDaddy, Namecheap, Hostinger):

1. Add an **A Record**:
   - **Type**: `A`
   - **Name / Host**: `campaigns` (or `campaigns.gitakshmi.com`)
   - **Value / Target IP**: `YOUR_WINDOWS_SERVER_PUBLIC_IP`
   - **TTL**: `Auto` or `300 seconds`

---

## 🔒 2. SSL / HTTPS Setup Options for Windows Server

Choose either **Option A (Cloudflare - Recommended & Easiest)** or **Option B (Free Let's Encrypt with Win-ACME)**:

### 🌟 Option A: Cloudflare SSL (Zero-Install, 2 Minutes)
1. Point your DNS nameservers to Cloudflare.
2. In the DNS tab, ensure the `campaigns` A record has the **Orange Cloud (Proxied)** enabled.
3. In the Cloudflare dashboard:
   - Go to **SSL/TLS** -> Select **Flexible** or **Full**.
   - Go to **Edge Certificates** -> Enable **Always Use HTTPS**.
4. **Done!** Cloudflare handles the SSL handshake automatically; traffic reaches your server on port 80/5000 securely.

---

### 🛡️ Option B: Free Let's Encrypt with Win-ACME (Direct SSL on Windows)
1. Download **Win-ACME** from [win-acme.com](https://www.win-acme.com/).
2. Extract to `C:\win-acme` and run `wacs.exe` as Administrator.
3. Choose:
   - `M`: Create certificate (full options)
   - `1`: Single binding of an IIS site OR manual host: `campaigns.gitakshmi.com`
   - Win-ACME will automatically generate the certificate and set up an auto-renewal Windows Scheduled Task.

---

## 🛠️ 3. Windows Server Firewall Configuration

Open PowerShell as **Administrator** on your RDP server and allow HTTP, HTTPS, and application ports:

```powershell
# Allow Port 80 (HTTP)
New-NetFirewallRule -DisplayName "HTTP (Port 80)" -Direction Inbound -LocalPort 80 -Protocol TCP -Action Allow

# Allow Port 443 (HTTPS)
New-NetFirewallRule -DisplayName "HTTPS (Port 443)" -Direction Inbound -LocalPort 443 -Protocol TCP -Action Allow

# Allow Port 5000 (Internal App Port)
New-NetFirewallRule -DisplayName "Node App (Port 5000)" -Direction Inbound -LocalPort 5000 -Protocol TCP -Action Allow
```

---

## ⚡ 4. 1-Click Deployment on RDP

1. Pull or copy the project into your preferred directory (e.g. `C:\projects\Whatsapp_marketing`).
2. Double-click **`deploy.bat`** (or in PowerShell run `.\deploy.ps1`).

The automated script:
- Verifies Node.js & npm.
- Sets up `logs/`, `backend/sessions/`, and `backend/public/uploads/campaigns/`.
- Configures environment files for `https://campaigns.gitakshmi.com`.
- Installs all dependencies and builds the production frontend (`npm run build`).
- Starts/restarts the application in **PM2**.

---

## 🔄 5. Run 24/7 in Background with PM2

To ensure the server never stops when you log off RDP:

```powershell
# Install PM2 globally
npm install -g pm2

# Start the application using the preconfigured ecosystem file
pm2 start ecosystem.config.js
pm2 save

# Make PM2 start on Windows boot
npm install -g pm2-windows-startup
pm2-startup install
pm2 save
```

### Useful Management Commands:
```powershell
pm2 status                              # Check process status
pm2 logs whatsapp-marketing-server     # View live logs
pm2 restart whatsapp-marketing-server  # Restart app
```

---

## 👤 6. Provision the Initial Super Admin

To create or verify your platform super admin credentials in MongoDB:

```powershell
npm run provision:super-admin
```

This registers the account with the credentials specified in [backend/.env](file:///d:/PROJECTS/Whatsapp_marketing/backend/.env).

---

## 🚦 7. Verification & Live URLs

Open your browser to:
- **Application**: [https://campaigns.gitakshmi.com](https://campaigns.gitakshmi.com)
- **API Health**: `https://campaigns.gitakshmi.com/api/health`
- **Database Status**: `https://campaigns.gitakshmi.com/api/v1/health`

```json
{
  "success": true,
  "status": "ok",
  "database": {
    "status": "connected"
  },
  "uptimeSeconds": 150
}
```
