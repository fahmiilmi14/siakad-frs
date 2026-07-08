// mock-server.js - Self-contained Mock Academic Portal & Telegram API Server
const http = require('http');
const url = require('url');
const fs = require('fs');
const path = require('path');

const PORT = 3000;

// In-memory State
let state = {
  frs_open: false,
  session_active: true,
  alert_message: null,
  courses: [
    {
      code: "IF184301",
      name: "Struktur Data",
      classes: {
        A: { id: "sd_a", kuota: 40, terisi: 38 },
        B: { id: "sd_b", kuota: 40, terisi: 35 },
        C: { id: "sd_c", kuota: 40, terisi: 40 }
      }
    },
    {
      code: "IF184302",
      name: "Basis Data",
      classes: {
        A: { id: "bd_a", kuota: 30, terisi: 29 },
        B: { id: "bd_b", kuota: 30, terisi: 30 },
        C: { id: "bd_c", kuota: 30, terisi: 28 }
      }
    },
    {
      code: "IF184303",
      name: "Pemrograman Berorientasi Objek",
      classes: {
        A: { id: "pbo_a", kuota: 45, terisi: 45 },
        B: { id: "pbo_b", kuota: 45, terisi: 43 }
      }
    }
  ],
  enrolled_classes: [], // List of IDs that are successfully taken
  server_logs: [],
  telegram_messages: [],
  telegram_updates: [],
  update_counter: 100,
  message_counter: 500
};

// Reset State Helper
function resetState() {
  state.frs_open = false;
  state.session_active = true;
  state.alert_message = null;
  state.enrolled_classes = [];
  
  state.courses[0].classes.A.terisi = 38;
  state.courses[0].classes.B.terisi = 35;
  state.courses[0].classes.C.terisi = 40;
  
  state.courses[1].classes.A.terisi = 29;
  state.courses[1].classes.B.terisi = 30;
  state.courses[1].classes.C.terisi = 28;
  
  state.courses[2].classes.A.terisi = 45;
  state.courses[2].classes.B.terisi = 43;

  state.telegram_messages = [];
  state.telegram_updates = [];
  
  logServer("State direset ke default.");
}

// Log Helper
function logServer(text) {
  const timestamp = new Date().toLocaleTimeString('id-ID');
  const entry = `[${timestamp}] ${text}`;
  state.server_logs.push(entry);
  if (state.server_logs.length > 30) state.server_logs.shift();
  console.log(`[MOCK SERVER] ${entry}`);
}

// Start Server
const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  const method = req.method;

  // Add CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  // 1. ROUTE: GET /control (Admin Dashboard)
  if (pathname === '/' || pathname === '/control') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderControlPanelHTML());
    return;
  }

  // 2. ROUTE: GET /list_frs.php (Academic FRS Portal Page)
  if (pathname === '/list_frs.php') {
    logServer("Akses GET /list_frs.php");

    // Check Session Active
    if (!state.session_active) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderSessionExpiredHTML());
      return;
    }

    // Check action = ambil
    if (parsedUrl.query.action === 'ambil' && parsedUrl.query.class_id) {
      const classId = parsedUrl.query.class_id;
      handleEnrollmentAction(classId);
      // Redirect back to clean URL
      res.writeHead(302, { 'Location': '/list_frs.php' });
      res.end();
      return;
    }

    // Render Portal
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderFRSPageHTML());
    return;
  }

  // 3. ROUTE: GET /api/state
  if (pathname === '/api/state' && method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      frs_open: state.frs_open,
      session_active: state.session_active,
      courses: state.courses,
      logs: state.server_logs,
      messages: state.telegram_messages
    }));
    return;
  }

  // 4. ROUTE: POST /api/state (Update status)
  if (pathname === '/api/state' && method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        if (payload.frs_open !== undefined) {
          state.frs_open = !!payload.frs_open;
          logServer(`Status FRS diubah menjadi: ${state.frs_open ? 'DIBUKA' : 'DITUTUP'}`);
        }
        if (payload.session_active !== undefined) {
          state.session_active = !!payload.session_active;
          logServer(`Status Sesi Akademik diubah menjadi: ${state.session_active ? 'AKTIF' : 'EXPIRED'}`);
        }
        if (payload.update_class_capacity !== undefined) {
          const { classId, terisi } = payload.update_class_capacity;
          let updated = false;
          for (const course of state.courses) {
            for (const letter in course.classes) {
              if (course.classes[letter].id === classId) {
                course.classes[letter].terisi = terisi;
                logServer(`Kapasitas Terisi untuk ${course.name} Kelas ${letter} diubah menjadi ${terisi}`);
                updated = true;
                break;
              }
            }
            if (updated) break;
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
      } catch (e) {
        res.writeHead(400);
        res.end('Invalid JSON');
      }
    });
    return;
  }

  // 5. ROUTE: POST /api/reset
  if (pathname === '/api/reset' && method === 'POST') {
    resetState();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true }));
    return;
  }

  // 6. ROUTE: POST /api/telegram/callback (Simulate Telegram Inline Button Click)
  if (pathname === '/api/telegram/callback' && method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body); // { callback_data, message_id }
        const callbackQueryId = 'cb_' + Date.now();
        
        // Log in Server logs
        logServer(`User klik tombol Telegram: "${payload.callback_data}"`);

        // Add to Telegram Message UI
        state.telegram_messages.push({
          id: ++state.message_counter,
          sender: 'user',
          text: `[Klik Tombol] ${payload.callback_data}`,
          time: new Date().toLocaleTimeString('id-ID')
        });

        // Queue update for background long polling
        state.telegram_updates.push({
          update_id: ++state.update_counter,
          callback_query: {
            id: callbackQueryId,
            data: payload.callback_data,
            message: {
              message_id: payload.message_id
            }
          }
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
      } catch (e) {
        res.writeHead(400);
        res.end('Invalid JSON');
      }
    });
    return;
  }

  // ==========================================
  // TELEGRAM BOT API MOCK ENDPOINTS
  // ==========================================

  // URL matching pattern for Telegram Bot API
  // https://api.telegram.org/bot<token>/<method>
  // In mock: /api/telegram/bot<token>/<method>

  const tgPattern = /^\/api\/telegram\/bot([^\/]+)\/(.+)$/;
  const match = pathname.match(tgPattern);

  if (match) {
    const token = match[1];
    const tgMethod = match[2];

    // TG: getUpdates
    if (tgMethod === 'getUpdates') {
      const offset = parseInt(parsedUrl.query.offset) || 0;
      
      // Filter updates matching offset
      const updatesToSend = state.telegram_updates.filter(up => up.update_id >= offset);
      
      // We simulate long polling: if no updates, hold connection for a bit or return empty quickly
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        result: updatesToSend
      }));
      
      // Optional: clean up old updates
      return;
    }

    // TG: sendMessage
    if (tgMethod === 'sendMessage') {
      let body = '';
      req.on('data', chunk => { body += chunk.toString(); });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body);
          const messageId = ++state.message_counter;
          
          logServer(`Telegram Bot mengirim pesan: "${payload.text.substring(0, 40)}..."`);
          
          // Save message to list
          state.telegram_messages.push({
            id: messageId,
            sender: 'bot',
            text: payload.text,
            reply_markup: payload.reply_markup,
            time: new Date().toLocaleTimeString('id-ID')
          });

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            ok: true,
            result: {
              message_id: messageId,
              text: payload.text
            }
          }));
        } catch (e) {
          res.writeHead(400);
          res.end('Invalid JSON');
        }
      });
      return;
    }

    // TG: editMessageText
    if (tgMethod === 'editMessageText') {
      let body = '';
      req.on('data', chunk => { body += chunk.toString(); });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body);
          const msgId = parseInt(payload.message_id);

          logServer(`Telegram Bot mengedit pesan ID ${msgId}`);

          // Find and update message
          const msgIndex = state.telegram_messages.findIndex(m => m.id === msgId);
          if (msgIndex !== -1) {
            state.telegram_messages[msgIndex].text = payload.text;
            state.telegram_messages[msgIndex].reply_markup = payload.reply_markup;
            state.telegram_messages[msgIndex].time = new Date().toLocaleTimeString('id-ID');
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch (e) {
          res.writeHead(400);
          res.end('Invalid JSON');
        }
      });
      return;
    }

    // TG: editMessageReplyMarkup
    if (tgMethod === 'editMessageReplyMarkup') {
      let body = '';
      req.on('data', chunk => { body += chunk.toString(); });
      req.on('end', () => {
        try {
          const payload = JSON.parse(body);
          const msgId = parseInt(payload.message_id);

          // Update reply markup
          const msgIndex = state.telegram_messages.findIndex(m => m.id === msgId);
          if (msgIndex !== -1) {
            state.telegram_messages[msgIndex].reply_markup = payload.reply_markup;
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch (e) {
          res.writeHead(400);
          res.end('Invalid JSON');
        }
      });
      return;
    }

    // TG: answerCallbackQuery
    if (tgMethod === 'answerCallbackQuery') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
  }

  // 404 Route Not Found
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('404 Not Found');
});

// Start listening
server.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`🚀 MOCK SERVER ITS FRS ASSISTANT BERJALAN`);
  console.log(`🔗 Portal Admin / Control Panel : http://localhost:${PORT}/control`);
  console.log(`🔗 Portal FRS (Target)         : http://localhost:${PORT}/list_frs.php`);
  console.log(`======================================================\n`);
  logServer("Server dimulai.");
});

// -------------------------------------------------------------
// ENROLLMENT PROCESSING LOGIC
// -------------------------------------------------------------

function handleEnrollmentAction(classId) {
  let found = false;
  let targetCourse = null;
  let targetClassLetter = null;
  let targetClass = null;

  for (const course of state.courses) {
    for (const letter in course.classes) {
      if (course.classes[letter].id === classId) {
        targetCourse = course;
        targetClassLetter = letter;
        targetClass = course.classes[letter];
        found = true;
        break;
      }
    }
    if (found) break;
  }

  if (!found) {
    state.alert_message = {
      type: 'danger',
      text: 'Mata kuliah / Kelas tidak ditemukan.'
    };
    logServer(`Gagal mengambil kelas ID "${classId}": Tidak ditemukan.`);
    return;
  }

  // Check capacity
  const sisa = targetClass.kuota - targetClass.terisi;
  if (sisa <= 0) {
    state.alert_message = {
      type: 'danger',
      text: `Gagal mengambil kelas. Kelas ${targetCourse.name} (${targetCourse.code}) Kelas ${targetClassLetter} sudah penuh!`
    };
    logServer(`Gagal mengambil ${targetCourse.name} - ${targetClassLetter}: Kelas Penuh!`);
  } else {
    // Check if already enrolled
    if (state.enrolled_classes.includes(classId)) {
      state.alert_message = {
        type: 'warning',
        text: `Mata kuliah ${targetCourse.name} - Kelas ${targetClassLetter} sudah Anda ambil sebelumnya.`
      };
      logServer(`Mata kuliah ${targetCourse.name} - Kelas ${targetClassLetter} sudah diambil.`);
    } else {
      // Enroll
      targetClass.terisi++;
      state.enrolled_classes.push(classId);
      state.alert_message = {
        type: 'success',
        text: `Berhasil mengambil mata kuliah ${targetCourse.name} (${targetCourse.code}) Kelas ${targetClassLetter}.`
      };
      logServer(`BERHASIL: Pengguna mengambil ${targetCourse.name} (${targetCourse.code}) Kelas ${targetClassLetter}.`);
    }
  }
}

// -------------------------------------------------------------
// MOCK PAGE HTML GENERATORS
// -------------------------------------------------------------

function renderSessionExpiredHTML() {
  return `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Login Akademik ITS</title>
    <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600&display=swap" rel="stylesheet">
    <style>
      body { font-family: 'Outfit', sans-serif; background-color: #f3f4f6; color: #374151; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
      .box { background: white; padding: 40px; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.05); text-align: center; max-width: 400px; }
      h2 { color: #ef4444; margin-top: 0; }
      p { margin-bottom: 24px; color: #6b7280; font-size: 0.95rem; }
      button { background-color: #3b82f6; color: white; border: none; padding: 10px 20px; font-weight: 600; border-radius: 6px; cursor: pointer; }
    </style>
  </head>
  <body>
    <div class="box">
      <h2>Sesi Login Habis!</h2>
      <p>Sesi login Anda di Akademik ITS telah berakhir. Silakan login kembali untuk mengakses data FRS Anda.</p>
      <button onclick="window.location.reload()">Refresh Halaman</button>
    </div>
  </body>
  </html>
  `;
}

function renderFRSPageHTML() {
  let alertHtml = '';
  if (state.alert_message) {
    const alertClass = state.alert_message.type === 'success' ? 'alert-success' : 'alert-danger';
    alertHtml = `<div class="alert ${alertClass}">${state.alert_message.text}</div>`;
    // Clear flash message after render
    state.alert_message = null;
  }

  let bodyContent = '';

  if (!state.frs_open) {
    bodyContent = `
      <div class="frs-closed-box">
        <h3>Masa Pengisian FRS Belum Dibuka</h3>
        <p>Masa pengisian Kartu Rencana Studi (FRS) untuk Semester Ganjil 2026/2027 belum aktif. Halaman akan terbuka otomatis sesuai jadwal akademik.</p>
        <span class="loader"></span>
        <p style="font-size:0.8rem; color:#9ca3af; margin-top: 8px;">Mencoba memuat ulang halaman secara otomatis...</p>
      </div>
    `;
  } else {
    let rowsHtml = '';
    let index = 0;
    
    state.courses.forEach(course => {
      for (const letter in course.classes) {
        index++;
        const c = course.classes[letter];
        const sisa = c.kuota - c.terisi;
        const isEnrolled = state.enrolled_classes.includes(c.id);
        
        let actionBtn = '';
        if (isEnrolled) {
          actionBtn = `<button class="btn-action btn-disabled" disabled>Sudah Diambil</button>`;
        } else if (sisa <= 0) {
          actionBtn = `<button class="btn-action btn-danger" disabled>Penuh</button>`;
        } else {
          actionBtn = `<a href="list_frs.php?action=ambil&class_id=${c.id}" id="btn-${c.id}" class="btn-action btn-ambil" data-class-id="${c.id}">Ambil</a>`;
        }

        const sisaClass = sisa === 0 ? 'text-danger font-bold' : (sisa <= 2 ? 'text-warning font-bold' : '');

        rowsHtml += `
          <tr>
            <td>${index}</td>
            <td>${course.code}</td>
            <td>${course.name}</td>
            <td style="text-align:center;">${letter}</td>
            <td style="text-align:center;">3</td>
            <td style="text-align:center;">${c.kuota}</td>
            <td style="text-align:center;">${c.terisi}</td>
            <td style="text-align:center;" class="${sisaClass}">${sisa}</td>
            <td style="text-align:center;">${actionBtn}</td>
          </tr>
        `;
      }
    });

    bodyContent = `
      <h3>Mata Kuliah Ditawarkan</h3>
      <table class="table-frs">
        <thead>
          <tr>
            <th>No</th>
            <th>Kode MK</th>
            <th>Nama Mata Kuliah</th>
            <th style="text-align:center;">Kelas</th>
            <th style="text-align:center;">SKS</th>
            <th style="text-align:center;">Kuota</th>
            <th style="text-align:center;">Terisi</th>
            <th style="text-align:center;">Sisa</th>
            <th style="text-align:center;">Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    `;
  }

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Akademik ITS - FRS</title>
    <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet">
    <style>
      body { font-family: 'Outfit', sans-serif; background-color: #f8fafc; color: #1e293b; margin: 0; padding: 24px; }
      .container { max-width: 900px; margin: 0 auto; background: white; padding: 24px; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.05); }
      header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #3b82f6; padding-bottom: 12px; margin-bottom: 20px; }
      h1 { font-size: 1.5rem; margin: 0; color: #1e3a8a; }
      .user-info { font-size: 0.85rem; text-align: right; color: #64748b; }
      .frs-closed-box { text-align: center; padding: 60px 20px; background-color: #f1f5f9; border-radius: 8px; border: 1px dashed #cbd5e1; }
      .frs-closed-box h3 { color: #475569; margin-top: 0; font-size: 1.25rem; }
      .frs-closed-box p { color: #64748b; font-size: 0.9rem; max-width: 500px; margin: 8px auto 20px auto; }
      .loader { width: 30px; height: 30px; border: 3px solid #cbd5e1; border-bottom-color: #3b82f6; border-radius: 50%; display: inline-block; animation: rotation 1s linear infinite; }
      @keyframes rotation { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
      .table-frs { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 0.9rem; }
      .table-frs th { background-color: #f1f5f9; padding: 12px; font-weight: 600; border-bottom: 2px solid #e2e8f0; text-align: left; }
      .table-frs td { padding: 12px; border-bottom: 1px solid #e2e8f0; }
      .btn-action { padding: 6px 12px; font-size: 0.8rem; font-weight: 600; border-radius: 6px; text-decoration: none; display: inline-block; border: none; cursor: pointer; }
      .btn-ambil { background-color: #3b82f6; color: white; }
      .btn-ambil:hover { background-color: #2563eb; }
      .btn-disabled { background-color: #10b981; color: white; cursor: not-allowed; }
      .btn-danger { background-color: #ef4444; color: white; cursor: not-allowed; }
      .alert { padding: 12px 16px; border-radius: 6px; margin-bottom: 16px; font-size: 0.9rem; font-weight: 500; }
      .alert-success { background-color: #d1fae5; color: #065f46; border: 1px solid #a7f3d0; }
      .alert-danger { background-color: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
      .alert-warning { background-color: #fef3c7; color: #92400e; border: 1px solid #fde68a; }
      .text-danger { color: #ef4444; }
      .text-warning { color: #f59e0b; }
      .font-bold { font-weight: 700; }
    </style>
  </head>
  <body>
    <div class="container">
      <header>
        <div>
          <h1>PORTAL AKADEMIK ITS</h1>
          <span style="font-size:0.8rem; color:#4b5563; font-weight:600;">FORMULIR RENCANA STUDI (FRS)</span>
        </div>
        <div class="user-info">
          <div><b>NRP:</b> 5025231099</div>
          <div><b>Nama:</b> Budi Cahyono</div>
          <div><b>Semester:</b> Ganjil 2026/2027</div>
        </div>
      </header>
      
      ${alertHtml}
      ${bodyContent}
    </div>
  </body>
  </html>
  `;
}

function renderControlPanelHTML() {
  return `
  <!DOCTYPE html>
  <html>
  <head>
    <title>ITS FRS Assistant Simulator Control Panel</title>
    <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&display=swap" rel="stylesheet">
    <style>
      :root {
        --bg-panel: #0f172a;
        --bg-card: #1e293b;
        --border: #334155;
        --text: #f8fafc;
        --text-muted: #94a3b8;
        --accent: #6366f1;
        --accent-hover: #4f46e5;
        --success: #10b981;
        --danger: #ef4444;
        --warning: #f59e0b;
      }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body { font-family: 'Outfit', sans-serif; background-color: var(--bg-panel); color: var(--text); height: 100vh; overflow: hidden; display: flex; }
      
      /* Control Area */
      .control-panel { flex: 1.2; padding: 24px; overflow-y: auto; display: flex; flex-direction: column; gap: 20px; border-right: 1px solid var(--border); }
      h2 { font-size: 1.4rem; font-weight: 700; margin-bottom: 4px; background: linear-gradient(135deg, #a5b4fc, #c084fc); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
      .subtitle { color: var(--text-muted); font-size: 0.85rem; margin-bottom: 12px; }
      
      /* Card */
      .card { background-color: var(--bg-card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
      .card h3 { font-size: 0.95rem; font-weight: 600; margin-bottom: 12px; border-bottom: 1px solid var(--border); padding-bottom: 6px; }
      
      /* Toggle buttons */
      .toggle-group { display: flex; gap: 12px; }
      .btn { padding: 10px 18px; border-radius: 8px; border: none; font-family: 'Outfit', sans-serif; font-size: 0.85rem; font-weight: 600; cursor: pointer; transition: all 0.2s; }
      .btn-primary { background-color: var(--accent); color: white; }
      .btn-primary:hover { background-color: var(--accent-hover); }
      .btn-danger { background-color: var(--danger); color: white; }
      .btn-success { background-color: var(--success); color: white; }
      .btn-secondary { background-color: #475569; color: white; }
      .btn-secondary:hover { background-color: #334155; }
      
      /* Table styling */
      table { width: 100%; border-collapse: collapse; font-size: 0.85rem; text-align: left; }
      th { color: var(--text-muted); padding: 8px; border-bottom: 1px solid var(--border); font-weight: 600; }
      td { padding: 10px 8px; border-bottom: 1px solid var(--border); }
      input[type="number"] { width: 50px; background: #0f172a; border: 1px solid var(--border); color: white; padding: 4px; border-radius: 4px; text-align: center; }

      /* Logger console */
      .console { background-color: #020617; border: 1px solid var(--border); border-radius: 8px; padding: 12px; font-family: monospace; font-size: 0.75rem; height: 120px; overflow-y: auto; display: flex; flex-direction: column; gap: 4px; color: #a5b4fc; }

      /* Telegram Mock Area */
      .telegram-mock { flex: 0.8; background-color: #0b0f17; display: flex; flex-direction: column; height: 100%; }
      .tg-header { background-color: #17212b; padding: 12px 20px; display: flex; align-items: center; gap: 12px; border-bottom: 1px solid #101921; }
      .tg-avatar { width: 36px; height: 36px; background: var(--accent); border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 700; color: white; }
      .tg-title { display: flex; flex-direction: column; }
      .tg-title span:first-child { font-weight: 600; font-size: 0.95rem; }
      .tg-title span:last-child { color: var(--success); font-size: 0.75rem; }
      
      .tg-chat { flex: 1; padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; background-image: radial-gradient(rgba(255,255,255,0.02) 1px, transparent 1px); background-size: 16px 16px; }
      .tg-message { max-width: 85%; padding: 10px 12px; border-radius: 12px; font-size: 0.85rem; line-height: 1.4; display: flex; flex-direction: column; gap: 6px; }
      .tg-msg-bot { background-color: #182533; align-self: flex-start; border-bottom-left-radius: 2px; }
      .tg-msg-user { background-color: #2b5278; align-self: flex-end; border-bottom-right-radius: 2px; }
      .tg-msg-time { align-self: flex-end; font-size: 0.65rem; color: #6c7883; margin-top: 2px; }
      
      /* Inline keyboards */
      .tg-keyboard { display: grid; grid-gap: 6px; margin-top: 6px; }
      .tg-kb-btn { background-color: #24303f; border: 1px solid #2e3e52; color: #7cb8ef; padding: 8px; border-radius: 6px; font-family: 'Outfit', sans-serif; font-size: 0.8rem; font-weight: 500; cursor: pointer; text-align: center; transition: background 0.15s; }
      .tg-kb-btn:hover { background-color: #2e3e52; }
    </style>
  </head>
  <body>
    
    <!-- Control Dashboard Left Side -->
    <div class="control-panel">
      <div>
        <h2>ITS FRS Assistant Simulator</h2>
        <div class="subtitle">Gunakan simulator offline ini untuk menguji fungsionalitas Chrome Extension secara lokal.</div>
      </div>

      <!-- Action States -->
      <div class="card">
        <h3>Server Simulasian</h3>
        <div style="display:flex; flex-direction:column; gap:12px;">
          <div>
            <div style="font-size:0.8rem; color:var(--text-muted); margin-bottom: 4px;">Status Portal FRS:</div>
            <div class="toggle-group">
              <button id="btn-frs-open" class="btn btn-secondary">Aktifkan FRS (Buka)</button>
              <button id="btn-frs-close" class="btn btn-secondary">Matikan FRS (Tutup)</button>
            </div>
          </div>
          <div>
            <div style="font-size:0.8rem; color:var(--text-muted); margin-bottom: 4px;">Sesi Login Akademik:</div>
            <div class="toggle-group">
              <button id="btn-sess-active" class="btn btn-secondary">Sesi Aktif</button>
              <button id="btn-sess-expired" class="btn btn-secondary">Sesi Habis</button>
            </div>
          </div>
          <div>
            <button id="btn-reset-simulator" class="btn btn-primary" style="margin-top:4px;">Reset Seluruh Simulator</button>
          </div>
        </div>
      </div>

      <!-- Courses Configuration on Server -->
      <div class="card">
        <h3>Kelas & Kapasitas</h3>
        <p class="subtitle" style="margin-bottom:8px;">Ubah kapasitas "Terisi" secara manual di bawah ini untuk mensimulasikan kelas yang penuh (Terisi >= Kuota).</p>
        <table>
          <thead>
            <tr>
              <th>Kode MK</th>
              <th>Nama MK</th>
              <th>Kelas</th>
              <th>Kuota</th>
              <th>Terisi (Edit)</th>
              <th>Sisa</th>
            </tr>
          </thead>
          <tbody id="tbl-courses-body">
            <!-- Rendered by JS -->
          </tbody>
        </table>
      </div>

      <!-- Server Logs -->
      <div class="card">
        <h3>Log Server Akademik</h3>
        <div id="div-logs" class="console">
          <!-- Server logs rendered here -->
        </div>
      </div>
    </div>

    <!-- Telegram App Simulator Right Side -->
    <div class="telegram-mock">
      <div class="tg-header">
        <div class="tg-avatar">F</div>
        <div class="tg-title">
          <span>ITS FRS Assistant Bot</span>
          <span>bot online</span>
        </div>
      </div>
      
      <div id="tg-chat-box" class="tg-chat">
        <div class="tg-message tg-msg-bot">
          Selamat datang di Simulator Telegram Chat. Pesan yang dikirim oleh extension Anda via API Bot akan muncul di sini.
          <span class="tg-msg-time">00:00:00</span>
        </div>
      </div>
    </div>

    <script>
      // Polling Simulator State every 1 second
      async function pollState() {
        try {
          const response = await fetch('/api/state');
          const data = await response.json();
          
          updateUI(data);
        } catch(e) {
          console.error("Gagal melakukan polling server state:", e);
        }
      }

      function updateUI(data) {
        // 1. Update FRS buttons class
        const btnFrsOpen = document.getElementById('btn-frs-open');
        const btnFrsClose = document.getElementById('btn-frs-close');
        if (data.frs_open) {
          btnFrsOpen.className = "btn btn-success";
          btnFrsClose.className = "btn btn-secondary";
        } else {
          btnFrsOpen.className = "btn btn-secondary";
          btnFrsClose.className = "btn btn-danger";
        }

        // 2. Update Session buttons class
        const btnSessActive = document.getElementById('btn-sess-active');
        const btnSessExpired = document.getElementById('btn-sess-expired');
        if (data.session_active) {
          btnSessActive.className = "btn btn-success";
          btnSessExpired.className = "btn btn-secondary";
        } else {
          btnSessActive.className = "btn btn-secondary";
          btnSessExpired.className = "btn btn-danger";
        }

        // 3. Render course table
        const tbody = document.getElementById('tbl-courses-body');
        tbody.innerHTML = '';
        data.courses.forEach(course => {
          for (const letter in course.classes) {
            const cls = course.classes[letter];
            const sisa = cls.kuota - cls.terisi;
            const tr = document.createElement('tr');
            
            tr.innerHTML = \`
              <td><code>\${course.code}</code></td>
              <td>\${course.name}</td>
              <td style="text-align:center;">\${letter}</td>
              <td style="text-align:center;">\${cls.kuota}</td>
              <td style="text-align:center;">
                <input type="number" value="\${cls.terisi}" onchange="updateTerisi('\${cls.id}', this.value)" min="0" max="\${cls.kuota}">
              </td>
              <td style="text-align:center; font-weight:bold; color: \${sisa <= 0 ? '#ef4444' : '#10b981'}">\${sisa}</td>
            \`;
            tbody.appendChild(tr);
          }
        });

        // 4. Render Server logs
        const divLogs = document.getElementById('div-logs');
        divLogs.innerHTML = '';
        data.logs.forEach(log => {
          const d = document.createElement('div');
          d.textContent = log;
          divLogs.appendChild(d);
        });
        divLogs.scrollTop = divLogs.scrollHeight;

        // 5. Render Telegram Chat Bubble
        const chatBox = document.getElementById('tg-chat-box');
        chatBox.innerHTML = '';
        
        data.messages.forEach(msg => {
          const divMsg = document.createElement('div');
          divMsg.className = msg.sender === 'bot' ? 'tg-message tg-msg-bot' : 'tg-message tg-msg-user';
          
          // Replace newlines with <br> and convert Markdown to HTML lightly
          let formattedText = msg.text
            .replace(/\\n/g, '<br>')
            .replace(/\\*([^*]+)\\*/g, '<b>$1</b>')
            .replace(/_(.*?)_/g, '<i>$1</i>');
            
          divMsg.innerHTML = \`<div>\${formattedText}</div>\`;

          // If Bot has inline keyboards, render them
          if (msg.sender === 'bot' && msg.reply_markup && msg.reply_markup.inline_keyboard) {
            const kbContainer = document.createElement('div');
            kbContainer.className = 'tg-keyboard';
            
            msg.reply_markup.inline_keyboard.forEach(row => {
              row.forEach(btn => {
                const btnEl = document.createElement('button');
                btnEl.className = 'tg-kb-btn';
                btnEl.textContent = btn.text;
                btnEl.onclick = () => handleTelegramButtonClick(btn.callback_data, msg.id);
                kbContainer.appendChild(btnEl);
              });
            });
            divMsg.appendChild(kbContainer);
          }

          const timeSpan = document.createElement('span');
          timeSpan.className = 'tg-msg-time';
          timeSpan.textContent = msg.time;
          divMsg.appendChild(timeSpan);
          
          chatBox.appendChild(divMsg);
        });
        // Auto scroll to bottom
        chatBox.scrollTop = chatBox.scrollHeight;
      }

      // Event Click: Change state on Server
      document.getElementById('btn-frs-open').onclick = () => updateState({ frs_open: true });
      document.getElementById('btn-frs-close').onclick = () => updateState({ frs_open: false });
      document.getElementById('btn-sess-active').onclick = () => updateState({ session_active: true });
      document.getElementById('btn-sess-expired').onclick = () => updateState({ session_active: false });
      document.getElementById('btn-reset-simulator').onclick = async () => {
        await fetch('/api/reset', { method: 'POST' });
        pollState();
      };

      async function updateState(newState) {
        await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newState)
        });
        pollState();
      }

      // Helper to update capacity terisi
      async function updateTerisi(classId, val) {
        // Send a custom endpoint request or custom payload
        // E.g. we post to a mock state update that modifies capacities
        // To be simple, we can construct the backend logic:
        await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ update_class_capacity: { classId, terisi: parseInt(val) } })
        });
        pollState();
      }

      // Event click inline button on chat
      async function handleTelegramButtonClick(callbackData, messageId) {
        await fetch('/api/telegram/callback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            callback_data: callbackData,
            message_id: messageId
          })
        });
        pollState();
      }

      // Start Polling every 1 sec
      setInterval(pollState, 1000);
      pollState();
    </script>
  </body>
  </html>
  `;
}
