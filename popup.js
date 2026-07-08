document.addEventListener('DOMContentLoaded', async () => {
  // Navigation elements
  const navButtons = document.querySelectorAll('.nav-btn');
  const tabContents = document.querySelectorAll('.tab-content');

  // Dashboard elements
  const btnToggleMonitor = document.getElementById('btn-toggle-monitor');
  const btnOpenTarget = document.getElementById('btn-open-target');
  const inputTargetUrl = document.getElementById('input-target-url');
  const selectRefreshInterval = document.getElementById('select-refresh-interval');
  const statusBadge = document.getElementById('status-badge');
  const badgeText = statusBadge.querySelector('.badge-text');
  const statTelegram = document.getElementById('stat-telegram');
  const statFrs = document.getElementById('stat-frs');
  const statLastCheck = document.getElementById('stat-last-check');
  const statCoursesCount = document.getElementById('stat-courses-count');
  const logConsole = document.getElementById('log-console');
  const btnClearLogs = document.getElementById('btn-clear-logs');

  // Config elements
  const selectSemester = document.getElementById('select-semester');
  const btnSaveSemester = document.getElementById('btn-save-semester');
  const formAddCourse = document.getElementById('form-add-course');
  const inputCourseCode = document.getElementById('input-course-code');
  const inputCourseName = document.getElementById('input-course-name');
  const courseListTbody = document.getElementById('course-list-tbody');

  // Telegram elements
  const inputTgToken = document.getElementById('input-tg-token');
  const inputTgChatId = document.getElementById('input-tg-chatid');
  const inputTgApi = document.getElementById('input-tg-api');
  const btnSaveTelegram = document.getElementById('btn-save-telegram');
  const btnTestTelegram = document.getElementById('btn-test-telegram');

  // State
  let courses = [];
  let isMonitoring = false;

  // Initialize
  await loadSettings();
  setupTabNavigation();
  setupEventListeners();
  startConsoleListening();

  // Tab Navigation Setup
  function setupTabNavigation() {
    navButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');
        
        // Toggle active button
        navButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        
        // Toggle active tab content
        tabContents.forEach(tab => {
          if (tab.id === targetTab) {
            tab.classList.add('active');
          } else {
            tab.classList.remove('active');
          }
        });
      });
    });
  }

  // Load Settings from Storage
  async function loadSettings() {
    return new Promise((resolve) => {
      chrome.storage.local.get([
        'semester',
        'courses',
        'tgToken',
        'tgChatId',
        'tgApi',
        'targetUrl',
        'refreshInterval',
        'isMonitoring',
        'logs',
        'lastCheckTime',
        'frsStatus'
      ], (result) => {
        // Semester
        if (result.semester) {
          selectSemester.value = result.semester;
        }
        
        // Courses
        courses = result.courses || [];
        renderCourses();
        
        // Telegram
        if (result.tgToken) inputTgToken.value = result.tgToken;
        if (result.tgChatId) inputTgChatId.value = result.tgChatId;
        if (result.tgApi) {
          inputTgApi.value = result.tgApi;
        } else {
          inputTgApi.value = 'https://api.telegram.org';
        }
        
        // Target URL
        if (result.targetUrl) {
          inputTargetUrl.value = result.targetUrl;
        } else {
          inputTargetUrl.value = 'https://akademik.its.ac.id/list_frs.php';
        }

        // Refresh Interval
        if (result.refreshInterval) {
          selectRefreshInterval.value = result.refreshInterval;
        } else {
          selectRefreshInterval.value = '5000';
        }
        
        // Monitoring status
        isMonitoring = !!result.isMonitoring;
        updateMonitoringUI(isMonitoring);
        
        // Telegram connection badge
        if (result.tgToken && result.tgChatId) {
          statTelegram.textContent = 'Terkoneksi';
          statTelegram.className = 'status-val text-success';
        } else {
          statTelegram.textContent = 'Belum Terkonfigurasi';
          statTelegram.className = 'status-val text-error';
        }

        // FRS Status badge
        if (result.frsStatus) {
          statFrs.textContent = result.frsStatus;
          if (result.frsStatus === 'DIBUKA') {
            statFrs.className = 'status-val text-success';
          } else if (result.frsStatus === 'BELUM DIBUKA') {
            statFrs.className = 'status-val text-warning';
          } else {
            statFrs.className = 'status-val text-error';
          }
        } else {
          statFrs.textContent = 'Menunggu';
          statFrs.className = 'status-val text-muted';
        }

        // Last check time
        if (result.lastCheckTime) {
          statLastCheck.textContent = result.lastCheckTime;
        } else {
          statLastCheck.textContent = '-';
        }
        
        // Render Logs
        if (result.logs) {
          renderLogs(result.logs);
        }
        
        resolve();
      });
    });
  }

  // Render Courses Table
  function renderCourses() {
    statCoursesCount.textContent = `${courses.length} Terdaftar`;
    
    if (courses.length === 0) {
      courseListTbody.innerHTML = `
        <tr>
          <td colspan="3" class="text-center text-muted">Belum ada mata kuliah yang didaftarkan.</td>
        </tr>
      `;
      return;
    }
    
    courseListTbody.innerHTML = '';
    courses.forEach((course, index) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><code>${escapeHtml(course.code)}</code></td>
        <td>${escapeHtml(course.name)}</td>
        <td class="action-btn-group">
          <button class="btn-icon-danger btn-delete-course" data-index="${index}" title="Hapus">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:16px; height:16px;">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
              <line x1="10" y1="11" x2="10" y2="17"/>
              <line x1="14" y1="11" x2="14" y2="17"/>
            </svg>
          </button>
        </td>
      `;
      courseListTbody.appendChild(tr);
    });

    // Add delete event listeners
    document.querySelectorAll('.btn-delete-course').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const index = parseInt(btn.getAttribute('data-index'));
        deleteCourse(index);
      });
    });
  }

  // Delete Course
  function deleteCourse(index) {
    const deleted = courses.splice(index, 1)[0];
    chrome.storage.local.set({ courses }, () => {
      renderCourses();
      addLog(`Mata kuliah [${deleted.code}] ${deleted.name} dihapus.`, 'info');
    });
  }

  // Render Console Logs
  function renderLogs(logs) {
    logConsole.innerHTML = '';
    logs.forEach(log => {
      const div = document.createElement('div');
      div.className = `log-entry ${log.type || 'system'}`;
      div.textContent = log.text;
      logConsole.appendChild(div);
    });
    // Auto scroll to bottom
    logConsole.scrollTop = logConsole.scrollHeight;
  }

  // Add Log helper (writes to storage so it propagates)
  function addLog(text, type = 'system') {
    const timestamp = new Date().toLocaleTimeString('id-ID');
    const fullText = `[${timestamp}] ${text}`;
    chrome.storage.local.get(['logs'], (result) => {
      const logs = result.logs || [];
      logs.push({ text: fullText, type });
      if (logs.length > 50) logs.shift(); // Keep last 50 logs
      chrome.storage.local.set({ logs }, () => {
        renderLogs(logs);
      });
    });
  }

  // Listen to Storage changes to update UI reactivity
  function startConsoleListening() {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      
      if (changes.logs) {
        renderLogs(changes.logs.newValue || []);
      }
      
      if (changes.isMonitoring) {
        isMonitoring = !!changes.isMonitoring.newValue;
        updateMonitoringUI(isMonitoring);
      }

      if (changes.lastCheckTime) {
        statLastCheck.textContent = changes.lastCheckTime.newValue || '-';
      }

      if (changes.frsStatus) {
        const status = changes.frsStatus.newValue;
        statFrs.textContent = status || 'Menunggu';
        if (status === 'DIBUKA') {
          statFrs.className = 'status-val text-success';
        } else if (status === 'BELUM DIBUKA') {
          statFrs.className = 'status-val text-warning';
        } else {
          statFrs.className = 'status-val text-error';
        }
      }
    });
  }

  // Update Toggle Monitoring Button & Badge UI
  function updateMonitoringUI(active) {
    if (active) {
      statusBadge.className = 'badge badge-active';
      badgeText.textContent = 'Monitoring Aktif';
      btnToggleMonitor.innerHTML = `<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; margin-right: 6px;"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect></svg><span>Hentikan Monitoring</span>`;
      btnToggleMonitor.className = 'btn btn-secondary';
    } else {
      statusBadge.className = 'badge badge-inactive';
      badgeText.textContent = 'Monitoring Mati';
      btnToggleMonitor.innerHTML = `<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; margin-right: 6px;"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg><span>Mulai Monitoring</span>`;
      btnToggleMonitor.className = 'btn btn-primary';
    }
  }

  // Setup event listeners for forms and buttons
  function setupEventListeners() {
    // 0. Refresh Interval Change
    selectRefreshInterval.addEventListener('change', () => {
      const interval = selectRefreshInterval.value;
      chrome.storage.local.set({ refreshInterval: interval }, () => {
        addLog(`Interval penyegaran diubah ke: ${selectRefreshInterval.options[selectRefreshInterval.selectedIndex].text}`, 'info');
      });
    });

    // 1. Toggle Monitoring
    btnToggleMonitor.addEventListener('click', () => {
      const targetUrl = inputTargetUrl.value.trim();
      if (!targetUrl) {
        alert('URL Target FRS tidak boleh kosong!');
        return;
      }

      // Ensure URL is valid
      try {
        new URL(targetUrl);
      } catch (e) {
        alert('Format URL Target FRS tidak valid!');
        return;
      }

      const nextState = !isMonitoring;
      
      chrome.storage.local.set({ 
        isMonitoring: nextState,
        targetUrl: targetUrl
      }, () => {
        updateMonitoringUI(nextState);
        addLog(nextState ? `Monitoring diaktifkan ke ${targetUrl}` : 'Monitoring dihentikan.', nextState ? 'success' : 'warn');
        
        // Notify background script
        chrome.runtime.sendMessage({ action: nextState ? 'start_monitoring' : 'stop_monitoring' });
      });
    });

    // 2. Open Target URL
    btnOpenTarget.addEventListener('click', () => {
      const url = inputTargetUrl.value.trim() || 'https://akademik.its.ac.id/list_frs.php';
      chrome.tabs.create({ url });
    });

    // 3. Clear Logs
    btnClearLogs.addEventListener('click', () => {
      chrome.storage.local.set({ logs: [] }, () => {
        logConsole.innerHTML = '';
      });
    });

    // 4. Save Semester
    btnSaveSemester.addEventListener('click', () => {
      const semester = selectSemester.value;
      chrome.storage.local.set({ semester }, () => {
        addLog(`Semester aktif disimpan: ${semester}`, 'info');
        alert('Semester berhasil disimpan!');
      });
    });

    // 5. Add Course Form
    formAddCourse.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = inputCourseCode.value.trim().toUpperCase();
      const name = inputCourseName.value.trim();
      
      if (!code || !name) return;
      
      // Check if duplicate
      if (courses.some(c => c.code === code)) {
        alert('Kode mata kuliah sudah terdaftar!');
        return;
      }

      courses.push({ code, name });
      chrome.storage.local.set({ courses }, () => {
        renderCourses();
        addLog(`Mata kuliah ditambahkan: [${code}] ${name}`, 'success');
        formAddCourse.reset();
      });
    });

    // 6. Save Telegram Configurations
    btnSaveTelegram.addEventListener('click', () => {
      const token = inputTgToken.value.trim();
      const chatId = inputTgChatId.value.trim();
      const apiEndpoint = inputTgApi.value.trim() || 'https://api.telegram.org';

      if (!token || !chatId) {
        alert('Bot Token dan Chat ID wajib diisi!');
        return;
      }

      chrome.storage.local.set({
        tgToken: token,
        tgChatId: chatId,
        tgApi: apiEndpoint
      }, () => {
        statTelegram.textContent = 'Terkoneksi';
        statTelegram.className = 'status-val text-success';
        addLog('Pengaturan Telegram berhasil disimpan.', 'success');
        alert('Pengaturan Telegram berhasil disimpan!');
      });
    });

    // 7. Test Telegram Notifications
    btnTestTelegram.addEventListener('click', async () => {
      const token = inputTgToken.value.trim();
      const chatId = inputTgChatId.value.trim();
      const apiEndpoint = inputTgApi.value.trim() || 'https://api.telegram.org';

      if (!token || !chatId) {
        alert('Konfigurasi Token dan Chat ID terlebih dahulu!');
        return;
      }

      btnTestTelegram.disabled = true;
      btnTestTelegram.innerHTML = `<svg class="btn-icon animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; margin-right: 6px;"><line x1="12" y1="2" x2="12" y2="6"></line><line x1="12" y1="18" x2="12" y2="22"></line><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"></line><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"></line><line x1="2" y1="12" x2="6" y2="12"></line><line x1="18" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"></line><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"></line></svg><span>Mengirim...</span>`;
      addLog('Mengirim notifikasi tes ke Telegram...', 'info');

      try {
        const url = `${apiEndpoint}/bot${token}/sendMessage`;
        const text = `🔔 *ITS FRS Assistant*\n\nKoneksi berhasil! Bot Anda siap digunakan untuk memantau FRS.`;
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            chat_id: chatId,
            text: text,
            parse_mode: 'Markdown'
          })
        });

        const data = await response.json();
        if (data.ok) {
          addLog('Notifikasi tes berhasil terkirim ke Telegram.', 'success');
          alert('Notifikasi tes berhasil terkirim! Silakan cek Telegram Anda.');
        } else {
          throw new Error(data.description || 'Gagal mengirim pesan.');
        }
      } catch (err) {
        addLog(`Telegram Error: ${err.message}`, 'error');
        alert(`Gagal mengirim notifikasi tes: ${err.message}`);
      } finally {
        btnTestTelegram.disabled = false;
        btnTestTelegram.innerHTML = `<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="width: 16px; height: 16px; margin-right: 6px;"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg><span>Uji Coba Kirim Notifikasi</span>`;
      }
    });
  }

  // Escape HTML string
  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }
});
