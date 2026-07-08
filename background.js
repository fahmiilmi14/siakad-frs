// background.js - Service Worker for ITS FRS Assistant

let appState = {
  isMonitoring: false,
  isPollingTelegram: false,
  lastProcessedUpdateId: 0,
  monitoredCourses: [],   // Array of {code, name}
  parsedClasses: [],      // Array of parsed classes from page
  selectedClasses: {},    // Map of "code_classLetter" -> boolean
  telegramMessageId: null,
  monitoringTabId: null,
  currentCaptchaImage: null, // Base64 captcha image
  waitingForCaptcha: null,   // Holds { targetClass, actionId } when waiting for input
  
  // Enrollment state machine
  enrollmentQueue: [],
  currentEnrollIndex: -1,
  enrollmentResults: [],  // Array of {courseCode, classLetter, status, message}
  activeEnrollPromise: null
};

// Log logger helper
function addLog(text, type = 'system') {
  const timestamp = new Date().toLocaleTimeString('id-ID');
  const fullText = `[${timestamp}] ${text}`;
  console.log(`[${type.toUpperCase()}] ${text}`);
  
  chrome.storage.local.get(['logs'], (result) => {
    const logs = result.logs || [];
    logs.push({ text: fullText, type });
    if (logs.length > 50) logs.shift();
    chrome.storage.local.set({ logs });
  });
}

// Alarm to keep background script alive and monitor state
chrome.alarms.create('keep_alive_alarm', { periodInMinutes: 0.5 });

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'keep_alive_alarm') {
    chrome.storage.local.get(['isMonitoring'], (result) => {
      if (result.isMonitoring) {
        // Ensure monitoring tab and Telegram polling are alive
        checkMonitoringTab();
        startTelegramPolling();
      }
    });
  }
});

// Startup & Message Listener
chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.set({
    isMonitoring: false,
    logs: [{ text: `[${new Date().toLocaleTimeString('id-ID')}] [SYSTEM] Extension terpasang. Siap digunakan.`, type: 'system' }],
    courses: [],
    frsStatus: 'BELUM DIBUKA',
    lastCheckTime: '-'
  });
  addLog('Extension terpasang.', 'system');
});

// Listen to commands from popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'start_monitoring') {
    startMonitoring();
    sendResponse({ success: true });
  } else if (message.action === 'stop_monitoring') {
    stopMonitoring();
    sendResponse({ success: true });
  } else if (message.action === 'log') {
    addLog(message.text, message.type);
    sendResponse({ success: true });
  } else if (message.action === 'parsed_status') {
    handleParsedStatus(message, sender.tab?.id);
    sendResponse({ success: true });
  }
});

// -------------------------------------------------------------
// MONITORING FUNCTIONS
// -------------------------------------------------------------

function startMonitoring() {
  appState.isMonitoring = true;
  chrome.storage.local.set({ isMonitoring: true });
  
  // Load configuration
  chrome.storage.local.get(['courses'], (result) => {
    appState.monitoredCourses = result.courses || [];
    addLog(`Memulai monitoring. Memantau ${appState.monitoredCourses.length} mata kuliah.`, 'info');
    
    // Open target tab and start processes
    checkMonitoringTab();
    startTelegramPolling();
  });
}

function stopMonitoring() {
  appState.isMonitoring = false;
  appState.isPollingTelegram = false;
  chrome.storage.local.set({ isMonitoring: false });
  addLog('Monitoring dihentikan.', 'warn');
  
  // Reset badges and values
  chrome.storage.local.set({ frsStatus: 'MATI' });
}

// Check/create the monitoring tab
function checkMonitoringTab() {
  if (!appState.isMonitoring) return;
  
  chrome.storage.local.get(['targetUrl'], (result) => {
    const targetUrl = result.targetUrl || 'https://akademik.its.ac.id/list_frs.php';
    
    if (appState.monitoringTabId !== null) {
      // Check if tab still exists
      chrome.tabs.get(appState.monitoringTabId, (tab) => {
        if (chrome.runtime.lastError || !tab) {
          addLog('Tab monitoring tidak ditemukan. Membuat tab baru...', 'warn');
          createMonitoringTab(targetUrl);
        } else {
          // Tab exists, trigger reload
          addLog('Menyegarkan tab monitoring...', 'info');
          chrome.tabs.reload(appState.monitoringTabId);
        }
      });
    } else {
      // Find existing tab or create new
      chrome.tabs.query({}, (tabs) => {
        const existingTab = tabs.find(t => t.url && t.url.includes('list_frs.php'));
        if (existingTab) {
          appState.monitoringTabId = existingTab.id;
          addLog(`Menghubungkan ke tab monitoring yang sudah ada (ID: ${existingTab.id}).`, 'info');
          chrome.tabs.reload(existingTab.id);
        } else {
          createMonitoringTab(targetUrl);
        }
      });
    }
  });
}

function createMonitoringTab(url) {
  chrome.tabs.create({
    url: url,
    active: false,    // Open in background
    pinned: true      // Pin it so user doesn't close it easily
  }, (tab) => {
    appState.monitoringTabId = tab.id;
    addLog(`Tab monitoring dibuat (ID: ${tab.id}). Pinned & Background.`, 'success');
  });
}

// -------------------------------------------------------------
// HTML DOM PARSING RESPONSE HANDLER
// -------------------------------------------------------------

function handleParsedStatus(message, tabId) {
  // Update last check timestamp
  const now = new Date().toLocaleTimeString('id-ID');
  chrome.storage.local.set({ lastCheckTime: now });

  if (message.status === 'SESSION EXPIRED') {
    addLog('Sesi login habis! Monitoring dihentikan.', 'error');
    stopMonitoring();
    sendTelegramNotification('⚠️ *ITS FRS Assistant Error*\n\nSesi login Akademik ITS Anda habis! Silakan login kembali untuk melanjutkan monitoring.');
    chrome.storage.local.set({ frsStatus: 'SESI HABIS' });
    return;
  }

  if (message.status === 'BELUM DIBUKA') {
    chrome.storage.local.set({ frsStatus: 'BELUM DIBUKA' });
    addLog('Masa FRS belum dibuka. Menunggu...', 'info');
    
    // Schedule next refresh based on configured interval
    if (appState.isMonitoring) {
      chrome.storage.local.get(['refreshInterval'], (result) => {
        const interval = parseInt(result.refreshInterval) || 5000;
        setTimeout(() => {
          if (appState.isMonitoring) {
            chrome.tabs.reload(appState.monitoringTabId);
          }
        }, interval);
      });
    }
    return;
  }

  if (message.status === 'DIBUKA' || message.status === 'DIBUKA_EMPTY') {
    chrome.storage.local.set({ frsStatus: 'DIBUKA' });
    
    // Semester Verification Check
    if (message.activeSemester) {
      chrome.storage.local.get(['semester'], (result) => {
        const configuredSemester = result.semester;
        if (configuredSemester) {
          const normConfigured = configuredSemester.toLowerCase().replace(/[^a-z0-9]/g, '');
          const normActive = message.activeSemester.toLowerCase().replace(/[^a-z0-9]/g, '');
          
          const containsYear = (normConfigured.includes('2025') && normActive.includes('2025')) || 
                               (normConfigured.includes('2026') && normActive.includes('2026')) ||
                               (normConfigured.includes('2027') && normActive.includes('2027'));
           const containsTerm = (normConfigured.includes('ganjil') && normActive.includes('ganjil')) || 
                               (normConfigured.includes('genap') && normActive.includes('genap')) ||
                               (normConfigured.includes('antara') && normActive.includes('antara'));
          
          if (!containsYear || !containsTerm) {
            addLog(`PERINGATAN: Semester aktif di portal (${message.activeSemester}) tidak cocok dengan konfigurasi (${configuredSemester})!`, 'error');
            sendTelegramNotification(`⚠️ *Peringatan ITS FRS Assistant*\n\nSemester aktif di portal akademik (${message.activeSemester}) TIDAK COCOK dengan konfigurasi semester aktif di extension Anda (${configuredSemester}). Mohon verifikasi kembali!`);
          }
        }
      });
    }
    
    const parsedData = message.data || [];
    addLog(`Portal FRS DIBUKA. Ditemukan ${parsedData.length} kelas di portal.`, 'success');
    
    // Match parsed classes against monitored courses
    const matched = [];
    parsedData.forEach(pClass => {
      const isMonitored = appState.monitoredCourses.some(m => m.code === pClass.code);
      if (isMonitored) {
        matched.push(pClass);
      }
    });

    appState.parsedClasses = matched;
    appState.currentCaptchaImage = message.captchaImageBase64;
    
    // If enrollment is active, feed the parser update into the active promise
    if (appState.activeEnrollPromise) {
      appState.activeEnrollPromise.onPageLoaded(matched, message.alertMessage);
      return;
    }

    if (matched.length === 0) {
      addLog('Tidak ada mata kuliah pilihan Anda yang ditemukan di halaman FRS saat ini.', 'warn');
      return;
    }

    // Initialize selections if not already done (pre-select available classes)
    let selectionUpdated = false;
    matched.forEach(c => {
      const key = `${c.code}_${c.classLetter}`;
      if (appState.selectedClasses[key] === undefined) {
        // Preselect if it's not full
        appState.selectedClasses[key] = c.sisa > 0;
        selectionUpdated = true;
      }
    });

    // If FRS is open and we haven't sent the telegram option selection message yet, send it!
    if (appState.telegramMessageId === null && appState.isMonitoring) {
      sendTelegramClassSelection();
    }
  }
}

// -------------------------------------------------------------
// TELEGRAM COMM & BOT INTERACTION
// -------------------------------------------------------------

async function getTelegramConfig() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['tgToken', 'tgChatId', 'tgApi'], (result) => {
      resolve({
        token: result.tgToken,
        chatId: result.tgChatId,
        apiUrl: result.tgApi || 'https://api.telegram.org'
      });
    });
  });
}

// Send standard message to Telegram
async function sendTelegramNotification(text) {
  const { token, chatId, apiUrl } = await getTelegramConfig();
  if (!token || !chatId) return;

  try {
    const response = await fetch(`${apiUrl}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text,
        parse_mode: 'Markdown'
      })
    });
    return await response.json();
  } catch (e) {
    addLog(`Gagal mengirim notifikasi Telegram: ${e.message}`, 'error');
  }
}

// Send photo (captcha) to Telegram using multipart/form-data
async function sendTelegramPhoto(chatId, base64Photo, captionText) {
  const { token, apiUrl } = await getTelegramConfig();
  if (!token || !chatId || !base64Photo) return;

  try {
    const resBlob = await fetch(base64Photo);
    const blob = await resBlob.blob();

    const formData = new FormData();
    formData.append('chat_id', chatId);
    formData.append('photo', blob, 'captcha.png');
    formData.append('caption', captionText);
    formData.append('parse_mode', 'Markdown');

    const response = await fetch(`${apiUrl}/bot${token}/sendPhoto`, {
      method: 'POST',
      body: formData
    });
    return await response.json();
  } catch (e) {
    addLog(`Gagal mengirim foto Telegram: ${e.message}`, 'error');
  }
}

// Generate the message text containing classes and their status
function generateTelegramMessageText() {
  let text = `🔔 *ITS FRS Assistant*\n`;
  text += `Portal FRS telah DIBUKA!\n\n`;
  text += `Daftar kelas yang dipantau (Silakan pilih):\n\n`;

  // Group by Course Code/Name
  const coursesMap = {};
  appState.parsedClasses.forEach(c => {
    if (!coursesMap[c.code]) {
      coursesMap[c.code] = { name: c.name, classes: [] };
    }
    coursesMap[c.code].classes.push(c);
  });

  for (const code in coursesMap) {
    const course = coursesMap[code];
    text += `📚 *${course.name}* (${code})\n`;
    
    course.classes.forEach(c => {
      const key = `${c.code}_${c.classLetter}`;
      const isSelected = !!appState.selectedClasses[key];
      
      let statusEmoji = c.sisa > 0 ? '🟢' : '🔴';
      let checkmark = isSelected ? '✅' : '⬜';
      
      text += `${checkmark} ${statusEmoji} Kelas ${c.classLetter} (Sisa ${c.sisa}/${c.kuota})\n`;
    });
    text += `\n`;
  }
  
  text += `Pilih kelas dengan menekan tombol di bawah ini. Setelah selesai, tekan *🚀 Ambil Semua* untuk memproses.`;
  return text;
}

// Generate keyboard layout based on parsed classes
function generateTelegramInlineKeyboard() {
  const keyboard = [];
  
  appState.parsedClasses.forEach(c => {
    const key = `${c.code}_${c.classLetter}`;
    const isSelected = !!appState.selectedClasses[key];
    const checkmark = isSelected ? '✅' : '⬜';
    const statusEmoji = c.sisa > 0 ? '🟢' : '🔴';
    
    // Callback data: t_<codeIndex>_<class>
    // To fit within 64 bytes callback_data limit, we map codes to a simple key
    keyboard.push([{
      text: `${checkmark} ${statusEmoji} ${c.name} - ${c.classLetter}`,
      callback_data: `toggle_${c.code}_${c.classLetter}`
    }]);
  });

  // Action Button
  keyboard.push([{
    text: `🚀 Ambil Semua Kelas Terpilih`,
    callback_data: `ambil_semua`
  }]);

  return { inline_keyboard: keyboard };
}

// Send the initial inline keyboard selection message
async function sendTelegramClassSelection() {
  const { token, chatId, apiUrl } = await getTelegramConfig();
  if (!token || !chatId) return;

  const text = generateTelegramMessageText();
  const keyboard = generateTelegramInlineKeyboard();

  try {
    const response = await fetch(`${apiUrl}/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text,
        parse_mode: 'Markdown',
        reply_markup: keyboard
      })
    });
    
    const result = await response.json();
    if (result.ok) {
      appState.telegramMessageId = result.result.message_id;
      addLog('Menu pemilihan kelas dikirim ke Telegram.', 'info');
    } else {
      addLog(`Telegram Bot Error: ${result.description}`, 'error');
    }
  } catch (e) {
    addLog(`Gagal menghubungi Telegram: ${e.message}`, 'error');
  }
}

// Update the Telegram message (after user clicks toggles)
async function updateTelegramClassSelection() {
  const { token, chatId, apiUrl } = await getTelegramConfig();
  if (!token || !chatId || !appState.telegramMessageId) return;

  const text = generateTelegramMessageText();
  const keyboard = generateTelegramInlineKeyboard();

  try {
    await fetch(`${apiUrl}/bot${token}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: appState.telegramMessageId,
        text: text,
        parse_mode: 'Markdown',
        reply_markup: keyboard
      })
    });
  } catch (e) {
    addLog(`Gagal mengedit pesan Telegram: ${e.message}`, 'error');
  }
}

// Polling Loop for Telegram Bot Updates
async function startTelegramPolling() {
  if (appState.isPollingTelegram) return;
  appState.isPollingTelegram = true;
  
  addLog('Mulai polling pembaruan Telegram...', 'info');
  
  while (appState.isMonitoring && appState.isPollingTelegram) {
    const { token, apiUrl } = await getTelegramConfig();
    if (!token) {
      appState.isPollingTelegram = false;
      break;
    }

    try {
      const url = `${apiUrl}/bot${token}/getUpdates?offset=${appState.lastProcessedUpdateId + 1}&timeout=10`;
      const response = await fetch(url);
      const data = await response.json();
      
      if (data.ok && data.result.length > 0) {
        for (const update of data.result) {
          appState.lastProcessedUpdateId = update.update_id;
          await handleTelegramUpdate(update);
        }
      }
    } catch (e) {
      // Network errors or timeout
      console.log('Telegram update polling timeout/error. Retrying...', e.message);
    }
    
    // Small sleep between polls
    await new Promise(r => setTimeout(r, 1000));
  }
  
  addLog('Polling Telegram dihentikan.', 'warn');
}

// Handle Telegram events (callbacks from inline buttons)
// Handle Telegram events (callbacks from inline buttons & captcha text messages)
async function handleTelegramUpdate(update) {
  const { token, apiUrl } = await getTelegramConfig();
  
  // 1. Handle user typing Captcha (standard message reply)
  if (update.message && update.message.text) {
    const textMsg = update.message.text.trim();
    
    // Check if we are waiting for a captcha input
    if (appState.waitingForCaptcha) {
      const captchaCode = textMsg.toUpperCase();
      const waiting = appState.waitingForCaptcha;
      
      addLog(`Menerima Captcha dari Telegram: "${captchaCode}" untuk kelas ${waiting.targetClass.name}`, 'success');
      
      // Notify user via Telegram
      sendTelegramNotification(`⌛ *Memproses kelas ${waiting.targetClass.name} dengan Captcha: "${captchaCode}"...*`);
      
      // Clear waitingForCaptcha first to avoid duplicate submissions
      appState.waitingForCaptcha = null;
      
      // Set up pageLoadPromise to await page reload/scanned callback
      let timeoutId = null;
      const pageLoadPromise = new Promise((resolve) => {
        appState.activeEnrollPromise = {
          onPageLoaded: (updatedClasses, alertMsg) => {
            if (timeoutId) clearTimeout(timeoutId);
            appState.activeEnrollPromise = null;
            resolve({ updatedClasses, alertMsg });
          }
        };
        timeoutId = setTimeout(() => {
          appState.activeEnrollPromise = null;
          resolve({ timeout: true });
        }, 12000); // 12 seconds safety timeout
      });

      // Send to Content Script
      chrome.tabs.sendMessage(appState.monitoringTabId, {
        action: 'enroll_class',
        actionId: waiting.actionId,
        captchaCode: captchaCode
      }, async (response) => {
        if (chrome.runtime.lastError || !response || !response.success) {
          addLog(`Gagal memicu pendaftaran pada content script.`, 'error');
          recordEnrollResult(waiting.targetClass, 'GAGAL', 'Gagal memicu pendaftaran di halaman');
          appState.activeEnrollPromise = null;
          if (timeoutId) clearTimeout(timeoutId);
          
          appState.currentEnrollIndex++;
          setTimeout(processNextEnrollment, 1500);
          return;
        }

        addLog(`Aksi pendaftaran dikirim. Menunggu hasil pemuatan halaman...`, 'info');
        const result = await pageLoadPromise;

        if (result.timeout) {
          addLog(`Pemuatan halaman setelah pendaftaran timeout.`, 'warn');
          recordEnrollResult(waiting.targetClass, 'GAGAL', 'Timeout pemuatan halaman');
        } else {
          const updatedClass = result.updatedClasses.find(c => c.code === waiting.targetClass.code && c.classLetter === waiting.targetClass.classLetter);
          const alertText = result.alertMsg || '';

          if (updatedClass) {
            if (updatedClass.isEnrolled) {
              recordEnrollResult(waiting.targetClass, 'BERHASIL', 'Berhasil diambil');
            } else {
              if (alertText.toLowerCase().includes('penuh') || updatedClass.sisa === 0) {
                recordEnrollResult(waiting.targetClass, 'GAGAL', 'Kelas sudah penuh');
              } else if (alertText.length > 0) {
                recordEnrollResult(waiting.targetClass, 'GAGAL', alertText);
              } else {
                recordEnrollResult(waiting.targetClass, 'GAGAL', 'Gagal mengambil (penyebab tidak diketahui)');
              }
            }
          } else {
            if (alertText.length > 0) {
              recordEnrollResult(waiting.targetClass, 'GAGAL', alertText);
            } else {
              recordEnrollResult(waiting.targetClass, 'GAGAL', 'Kelas hilang dari daftar');
            }
          }
        }

        // Proceed to next class
        appState.currentEnrollIndex++;
        setTimeout(processNextEnrollment, 1500);
      });
    }
    return;
  }

  // 2. Handle Inline Button Clicks (Callbacks)
  if (update.callback_query) {
    const callback = update.callback_query;
    const data = callback.data;
    
    addLog(`Telegram Command: click button "${data}" dari User.`, 'info');

    // Acknowledge the callback immediately
    try {
      await fetch(`${apiUrl}/bot${token}/answerCallbackQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callback_query_id: callback.id })
      });
    } catch(e) {}

    if (data.startsWith('toggle_')) {
      const parts = data.replace('toggle_', '').split('_');
      const code = parts[0];
      const classLetter = parts[1];
      const key = `${code}_${classLetter}`;
      
      appState.selectedClasses[key] = !appState.selectedClasses[key];
      await updateTelegramClassSelection();
    } else if (data === 'ambil_semua') {
      startEnrollmentProcess();
    }
  }
}

// -------------------------------------------------------------
// ENROLLMENT PROCESS STATE MACHINE
// -------------------------------------------------------------

async function startEnrollmentProcess() {
  const { token, chatId, apiUrl } = await getTelegramConfig();
  
  const queue = [];
  appState.parsedClasses.forEach(c => {
    const key = `${c.code}_${c.classLetter}`;
    if (appState.selectedClasses[key]) {
      queue.push(c);
    }
  });

  if (queue.length === 0) {
    sendTelegramNotification('⚠️ *ITS FRS Assistant*\n\nTidak ada kelas yang Anda pilih untuk diambil.');
    addLog('Pengambilan kelas dibatalkan karena tidak ada kelas terpilih.', 'warn');
    return;
  }

  try {
    await fetch(`${apiUrl}/bot${token}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: appState.telegramMessageId,
        text: `⏳ *Memproses Pengambilan Kelas...*\n\nITS FRS Assistant sedang mengambil ${queue.length} kelas pilihan Anda di Akademik ITS secara berurutan. Mohon tunggu...`,
        parse_mode: 'Markdown'
      })
    });
  } catch(e) {}

  addLog(`Memulai pendaftaran ${queue.length} kelas terpilih secara sekuensial.`, 'info');
  
  appState.enrollmentQueue = queue;
  appState.currentEnrollIndex = 0;
  appState.enrollmentResults = [];
  
  processNextEnrollment();
}

async function processNextEnrollment() {
  if (appState.currentEnrollIndex >= appState.enrollmentQueue.length) {
    finishEnrollmentProcess();
    return;
  }

  const targetClass = appState.enrollmentQueue[appState.currentEnrollIndex];
  addLog(`[${appState.currentEnrollIndex + 1}/${appState.enrollmentQueue.length}] Mencoba mengambil [${targetClass.code}] ${targetClass.name} Kelas ${targetClass.classLetter}...`, 'info');

  if (!targetClass.actionId) {
    recordEnrollResult(targetClass, 'GAGAL', 'Tombol ambil tidak ditemukan / tidak aktif');
    appState.currentEnrollIndex++;
    processNextEnrollment();
    return;
  }

  // Request Captcha Input from User via Telegram
  const { chatId } = await getTelegramConfig();
  if (appState.currentCaptchaImage) {
    addLog(`Mengirim gambar captcha ke Telegram untuk kelas ${targetClass.name}...`, 'info');
    
    const captionText = `⏳ *[${appState.currentEnrollIndex + 1}/${appState.enrollmentQueue.length}] Mengambil kelas: ${targetClass.name} (Kelas ${targetClass.classLetter})*\n\nSilakan masukkan kode Captcha dari gambar di atas untuk melanjutkan:`;
    
    appState.waitingForCaptcha = {
      targetClass: targetClass,
      actionId: targetClass.actionId
    };
    
    await sendTelegramPhoto(chatId, appState.currentCaptchaImage, captionText);
  } else {
    // Fallback if captcha is missing
    addLog(`Peringatan: Gambar captcha tidak terdeteksi. Mencoba pendaftaran tanpa captcha...`, 'warn');
    
    appState.waitingForCaptcha = {
      targetClass: targetClass,
      actionId: targetClass.actionId
    };
    
    sendTelegramNotification(`⏳ *[${appState.currentEnrollIndex + 1}/${appState.enrollmentQueue.length}] Mengambil kelas: ${targetClass.name} (Kelas ${targetClass.classLetter})*\n\nGambar captcha tidak terdeteksi di halaman. Silakan coba ketik kode captcha jika Anda mengetahuinya:`);
  }
}

function recordEnrollResult(targetClass, status, message) {
  appState.enrollmentResults.push({
    code: targetClass.code,
    name: targetClass.name,
    classLetter: targetClass.classLetter,
    status: status,
    message: message
  });
  
  if (status === 'BERHASIL') {
    addLog(`[BERHASIL] [${targetClass.code}] ${targetClass.name} Kelas ${targetClass.classLetter}`, 'success');
  } else {
    addLog(`[GAGAL] [${targetClass.code}] ${targetClass.name} Kelas ${targetClass.classLetter}: ${message}`, 'error');
  }
}

async function finishEnrollmentProcess() {
  addLog('Seluruh antrian pengambilan kelas telah selesai diproses.', 'success');
  
  // Format summary report
  let text = `📊 *Laporan Hasil FRS*\n\n`;
  text += `Pengambilan kelas otomatis telah selesai dilakukan:\n\n`;
  
  appState.enrollmentResults.forEach((res, i) => {
    let emoji = res.status === 'BERHASIL' ? '✅' : '❌';
    text += `${i+1}. *${res.name} - Kelas ${res.classLetter}*\n`;
    text += `    Status: ${emoji} *${res.status}*\n`;
    text += `    Keterangan: ${res.message}\n\n`;
  });

  text += `Silakan buka portal FRS Anda untuk melakukan verifikasi akhir.`;
  
  await sendTelegramNotification(text);
  
  // Reset telegram message tracking so it can trigger next time if needed
  appState.telegramMessageId = null;
  appState.selectedClasses = {};
  
  // Turn off monitoring as the FRS session has run its course
  stopMonitoring();
}
