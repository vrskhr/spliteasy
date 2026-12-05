// Voice input for the chat box (browser speech recognition; hidden where unsupported).
// Voice input for the chat box (browser speech recognition; hidden where unsupported).
let recog = null;
function setupMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('chatMic');
  if (!SR) return;
  btn.hidden = false;
  btn.addEventListener('click', () => {
    if (recog) return recog.stop();
    const input = $('chatInput');
    const base = input.value ? input.value.trim() + ' ' : '';
    recog = new SR();
    recog.lang = navigator.language || 'en-US';
    recog.interimResults = true;
    recog.onresult = e => {
      input.value = (base + Array.from(e.results).map(r => r[0].transcript).join('')).slice(0, input.maxLength);
    };
    recog.onerror = e => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') showToast('Allow microphone access to use voice.');
      else if (e.error !== 'no-speech' && e.error !== 'aborted') showToast('Voice input failed. Try again.');
    };
    recog.onend = () => { recog = null; btn.classList.remove('listening'); input.focus(); };
    btn.classList.add('listening');
    try { recog.start(); } catch { recog = null; btn.classList.remove('listening'); }
  });
}
