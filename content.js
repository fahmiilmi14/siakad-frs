// content.js - Injected into list_frs.php
console.log('ITS FRS Assistant content script loaded.');

let scanTimeout = null;

// Function to log messages back to the extension background/popup console
function logToExtension(text, type = 'info') {
  chrome.runtime.sendMessage({ action: 'log', text, type });
}

// Function to execute code directly in the page's main context
function executeInMainWorld(codeStr) {
  try {
    const script = document.createElement('script');
    script.textContent = codeStr;
    (document.head || document.documentElement).appendChild(script);
    script.remove();
  } catch (e) {
    console.error('Failed to execute script in main world:', e);
  }
}

// Function to scan the FRS page DOM
function scanPage() {
  const htmlContent = document.body.innerText.toLowerCase();

  // 1. Check for Session Expired
  if (
    htmlContent.includes('session expired') || 
    htmlContent.includes('silakan login') || 
    htmlContent.includes('login kembali') || 
    htmlContent.includes('sesi habis') || 
    document.title.toLowerCase().includes('login')
  ) {
    chrome.runtime.sendMessage({ action: 'parsed_status', status: 'SESSION EXPIRED' });
    return;
  }

  // 2. Check for FRS Closed
  // Note: If FRS is open but empty, we shouldn't treat "belum masa FRS" in inactive badges as FRS Closed
  // We check if the FRS title exists and we have active schedules, or if the main table/options are present
  // In the real page: "Belum masa FRS" appears as a label. Let's inspect if the status says "Belum masa FRS" in active highlight.
  const isBelumMasaActive = !!document.querySelector('.jadwal_hl.hl_active_red')?.innerText.toLowerCase().includes('belum') ||
                            (htmlContent.includes('belum masa frs') && !htmlContent.includes('pengisian:') && !document.querySelector('select[name^="kelas"]'));
  
  if (isBelumMasaActive) {
    chrome.runtime.sendMessage({ action: 'parsed_status', status: 'BELUM DIBUKA' });
    return;
  }

  // 3. Look for Alerts (e.g. enrollment results)
  let alertMessage = null;
  const alertEl = document.querySelector('.alert, .message-box, #error-message, .status-message');
  if (alertEl) {
    alertMessage = alertEl.innerText.trim();
    logToExtension(`Menerima pesan portal: "${alertMessage}"`, 'info');
  }

  // 3b. Extract Active Semester Info from page (dropdowns or header text)
  let activeSemester = null;
  const termSelect = document.getElementById('semesterTerm');
  const yearSelect = document.getElementById('thnAjaran');
  if (termSelect && yearSelect) {
    const termText = termSelect.options[termSelect.selectedIndex]?.text || '';
    const yearText = yearSelect.value || '';
    if (termText && yearText) {
      activeSemester = `${yearText} ${termText}`;
    }
  }
  if (!activeSemester) {
    const semMatch = document.body.innerText.match(/Periode\s*:\s*([a-zA-Z0-9\/ ]+)/i) || 
                      document.body.innerText.match(/Semester\s*:\s*([a-zA-Z0-9\/ ]+)/i);
    if (semMatch) {
      activeSemester = semMatch[1].trim();
    }
  }

  // 3c. Scan for already enrolled classes in the grid table (.GridStyle)
  const enrolledClasses = [];
  const gridTable = document.querySelector('.GridStyle');
  if (gridTable) {
    const rows = gridTable.querySelectorAll('tr');
    rows.forEach(row => {
      const cols = row.querySelectorAll('td');
      if (cols.length >= 5) {
        const code = cols[1].innerText.trim().toUpperCase();
        const classLetter = cols[3].innerText.trim().toUpperCase();
        const codeRegex = /^[A-Z0-9]{4,10}$/;
        if (codeRegex.test(code)) {
          enrolledClasses.push(`${code}_${classLetter}`);
        }
      }
    });
  }

  // 3d. Get Captcha image base64
  let captchaImageBase64 = null;
  const captchaImg = document.getElementById('captcha_image');
  if (captchaImg) {
    // If image has loaded completely, draw it to canvas
    if (captchaImg.complete && captchaImg.naturalWidth !== 0) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = captchaImg.naturalWidth || captchaImg.width;
        canvas.height = captchaImg.naturalHeight || captchaImg.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(captchaImg, 0, 0);
        captchaImageBase64 = canvas.toDataURL('image/png');
      } catch (e) {
        console.error('Canvas captcha draw error: ', e);
      }
    } else {
      // Re-trigger scan once the image loads
      captchaImg.onload = () => {
        if (scanTimeout) clearTimeout(scanTimeout);
        scanTimeout = setTimeout(scanPage, 200);
      };
    }
  }

  // 4. Hybrid Parser: Parse both <select> dropdowns and table rows
  const parsedCourses = [];

  // A. Parse select dropdown offerings (Kelas SKPB, Kelas Dep, etc.)
  const selectElements = document.querySelectorAll('select[name^="kelas"], select[id^="kelas"]');
  selectElements.forEach(select => {
    const options = select.querySelectorAll('option');
    options.forEach(option => {
      const val = option.value;
      if (!val || val === "") return; // Skip empty header option
      
      // Clean text by replacing &nbsp; and multiple spaces with a single space
      const optionText = option.innerText.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      
      // Regex parsing for option text: e.g. "SF234101 Fisika 1(5) 1 26/30 | SEMUA PRODI"
      const optionRegex = /^([A-Z0-9]+)\s+([^(]+)\((\d+)\)\s+([A-Z0-9a-z-]+)\s+(\d+)\/(\d+)/i;
      const match = optionText.match(optionRegex);
      
      if (match) {
        const code = match[1].toUpperCase();
        const name = match[2].trim();
        const sks = parseInt(match[3]) || 0;
        const classLetter = match[4].trim().toUpperCase();
        const terisi = parseInt(match[5]) || 0;
        const kuota = parseInt(match[6]) || 0;
        const sisa = kuota - terisi;
        
        const key = `${code}_${classLetter}`;
        const isEnrolled = enrolledClasses.includes(key);
        const canEnroll = sisa > 0 && !isEnrolled;
        const actionId = `${select.id}:${val}`; // custom format selectId:optionValue
        
        // Avoid duplicates in parsing
        if (!parsedCourses.some(c => c.code === code && c.classLetter === classLetter)) {
          parsedCourses.push({
            code,
            name,
            classLetter,
            sks,
            kuota,
            terisi,
            sisa,
            isEnrolled,
            canEnroll,
            actionId
          });
        }
      }
    });
  });

  // B. Parse table row offerings (if any department classes are rendered as table rows instead of dropdowns)
  const rows = document.querySelectorAll('table tr');
  rows.forEach((row, index) => {
    const cols = row.querySelectorAll('td');
    if (cols.length >= 8) {
      const code = cols[1].innerText.trim().toUpperCase();
      const name = cols[2].innerText.trim();
      const classLetter = cols[3].innerText.trim().toUpperCase();
      const sks = parseInt(cols[4].innerText.trim()) || 0;
      const kuota = parseInt(cols[5].innerText.trim()) || 0;
      const terisi = parseInt(cols[6].innerText.trim()) || 0;
      const sisa = parseInt(cols[7].innerText.trim()) || 0;
      
      const actionCol = cols[cols.length - 1];
      const actionBtn = actionCol.querySelector('button, a');
      
      const codeRegex = /^[A-Z0-9]{4,10}$/;
      if (codeRegex.test(code)) {
        // Skip if we already parsed this class via select
        if (parsedCourses.some(c => c.code === code && c.classLetter === classLetter)) return;

        let isEnrolled = enrolledClasses.includes(`${code}_${classLetter}`);
        let actionId = null;
        let canEnroll = false;

        if (actionBtn) {
          const btnText = actionBtn.innerText.trim().toLowerCase();
          if (btnText.includes('batal') || btnText.includes('drop') || btnText.includes('sudah diambil')) {
            isEnrolled = true;
          } else if (btnText.includes('ambil') || btnText.includes('pilih') || actionBtn.tagName === 'A' || actionBtn.classList.contains('btn-ambil')) {
            canEnroll = sisa > 0 && !isEnrolled;
            actionId = actionBtn.getAttribute('id') || 
                       actionBtn.getAttribute('data-class-id') || 
                       actionBtn.getAttribute('href') ||
                       `row-${index}`;
          }
        }

        parsedCourses.push({
          code,
          name,
          classLetter,
          sks,
          kuota,
          terisi,
          sisa,
          isEnrolled,
          canEnroll,
          actionId
        });
      }
    }
  });

  // Report results to background service worker
  if (parsedCourses.length > 0) {
    chrome.runtime.sendMessage({ 
      action: 'parsed_status', 
      status: 'DIBUKA', 
      data: parsedCourses,
      alertMessage: alertMessage,
      activeSemester: activeSemester,
      captchaImageBase64: captchaImageBase64
    });
  } else {
    // If no course offerings could be parsed, check if gerbang FRS is actually opened or empty
    const pageHasFRSForm = !!document.getElementById('sipform');
    if (pageHasFRSForm) {
      chrome.runtime.sendMessage({ 
        action: 'parsed_status', 
        status: 'DIBUKA_EMPTY', 
        data: [],
        activeSemester: activeSemester,
        captchaImageBase64: captchaImageBase64
      });
    } else {
      chrome.runtime.sendMessage({ action: 'parsed_status', status: 'BELUM DIBUKA' });
    }
  }
}

// Function to trigger click or form submit with captcha code
function triggerEnroll(actionId, captchaCode) {
  logToExtension(`Mengeksekusi pengambilan untuk: ${actionId} dengan kode captcha: ${captchaCode}`, 'info');

  if (actionId.includes(':')) {
    // Format selectId:optionValue
    const parts = actionId.split(':');
    const selectId = parts[0];
    const optionValue = parts.slice(1).join(':');

    const scriptCode = `
      const selectEl = document.getElementById("${selectId}");
      if (selectEl) {
        selectEl.value = "${optionValue}";
        
        document.getElementById("captcha_code").value = "${captchaCode}";
        document.getElementById("captcha_key").value = "${captchaCode}";
        document.getElementById("act").value = "ambil";
        document.getElementById("key").value = "${optionValue}";
        
        if (typeof goSubmit === 'function') {
          goSubmit();
        } else {
          const form = document.getElementById("sipform");
          if (form) form.submit();
        }
      }
    `;
    executeInMainWorld(scriptCode);
    return true;
  }

  if (actionId.startsWith('row-')) {
    const index = parseInt(actionId.split('-')[1]);
    const scriptCode = `
      const rows = document.querySelectorAll('table tr');
      const row = rows[${index}];
      if (row) {
        const btn = row.querySelector('td:last-child button, td:last-child a');
        if (btn) btn.click();
      }
    `;
    executeInMainWorld(scriptCode);
    return true;
  }

  // Fallback for standard ID click
  const scriptCode = `
    const btn = document.getElementById("${actionId}") || 
                document.querySelector(\`a[href="${actionId}"], button[data-class-id="${actionId}"]\`);
    if (btn) {
      btn.click();
    } else {
      const allBtns = document.querySelectorAll('button, a');
      for (let b of allBtns) {
        if (b.getAttribute('data-class-id') === "${actionId}" || 
            b.getAttribute('href') === "${actionId}" || 
            b.getAttribute('onclick')?.includes("${actionId}")) {
          b.click();
          break;
        }
      }
    }
  `;
  executeInMainWorld(scriptCode);
  return true;
}

// Message Listener from Background script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'scan_page') {
    scanPage();
    sendResponse({ success: true });
  } else if (message.action === 'enroll_class') {
    const success = triggerEnroll(message.actionId, message.captchaCode);
    sendResponse({ success });
  }
});

// Run scan on load (debounced slightly to let page scripts render)
window.addEventListener('load', () => {
  if (scanTimeout) clearTimeout(scanTimeout);
  scanTimeout = setTimeout(scanPage, 1000);
});

// Watch for DOM mutations in case the page load is dynamic
const observer = new MutationObserver(() => {
  if (scanTimeout) clearTimeout(scanTimeout);
  scanTimeout = setTimeout(scanPage, 1500);
});

observer.observe(document.body, {
  childList: true,
  subtree: true
});
