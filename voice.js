import { t } from './i18n.js';

export class VoiceManager {
  constructor(options = {}) {
    this.lang = options.lang || 'ja-JP';
    this.onFinal = options.onFinal || (() => {});
    this.onInterim = options.onInterim || (() => {});
    this.onStatus = options.onStatus || (() => {});
    this.onAutoSend = options.onAutoSend || null;
    this.autoRestartDelay = options.autoRestartDelay || 300;
    this.autoSendDelay = options.autoSendDelay || 1200;
    this.bargeIn = options.bargeIn || false;
    this.isListening = false;
    this.isSpeaking = false;
    this.wasListeningBeforeSpeak = false;
    this.recognition = null;
    this.finalBuffer = '';
    this._finalCount = 0;
    this.lastFinalChunk = '';
    this._autoSendTimer = null;
    this._speakQueue = [];
    this._currentUtterance = null;
    this._isSpeakingQueue = false;
    this.SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.isSupported = !!this.SpeechRecognition;
    this._wakeLock = null;
    this._wakeLockWanted = false;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this._wakeLockWanted && !this._wakeLock) this._acquireWakeLock();
    });
    // Croni専用ボイス
    this.rate = 0.92;
    this.pitch = 1.38;
   this.LS_VOICE = "cronygo_tts_voice";
    this.preferredVoiceURI = null;
    try{ this.preferredVoiceURI = localStorage.getItem(this.LS_VOICE); }catch{}
  }
  _dbg(msg) { try { if (window.__cronyDbg) window.__cronyDbg(msg); } catch {} }
  async _acquireWakeLock() {
    this._wakeLockWanted = true;
    if (!navigator.wakeLock || this._wakeLock || this._wakeLockPending) return;
    this._wakeLockPending = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!this._wakeLockWanted) { try { lock.release(); } catch {} return; }
      this._wakeLock = lock;
      this._dbg('[Voice] wakeLock acquired');
      lock.addEventListener('release', () => { this._dbg('[Voice] wakeLock released'); if (this._wakeLock === lock) this._wakeLock = null; });
    } catch (e) { this._dbg('[Voice] wakeLock FAIL ' + e.message); this._wakeLock = null; }
    finally { this._wakeLockPending = false; }
  }
  _releaseWakeLock() {
    this._wakeLockWanted = false;
    if (this._wakeLock) { try { this._wakeLock.release(); } catch {} this._wakeLock = null; }
  }
  removeConsecutiveDuplicates(text) {
    if (!text || text.length < 2) return text;
    let t = text.trim();
    t = t.replace(/(.)\1{3,}/g, '$1$1');
    let prev;
    do { prev = t; t = t.replace(/([A-Za-z]{2,})(\1)+/g, '$1'); t = t.replace(/(.{2,30})\1+/g, '$1'); } while (t !== prev);
    do { prev = t; t = t.replace(/(.{2,50}?)\s+\1/g, '$1'); t = t.replace(/(.{2,50}?)[\s　]+\1/g, '$1'); t = t.replace(/(.{2,50}?)[。！？？！\s　、，,]+\1/g, '$1'); } while (t !== prev);
    const sentenceRegex = /[^。！？\n?！]+[。！？\n?！]?/g;
    const sentences = t.match(sentenceRegex);
    if (sentences && sentences.length > 1) {
      const deduped = [];
      for (let s of sentences) {
        const trimmed = s.trim();
        if (!trimmed) continue;
        const last = deduped[deduped.length - 1];
        if (last && last.trim() === trimmed) continue;
        deduped.push(s);
      }
      t = deduped.join('');
    }
    t = t.replace(/(.{2,50})\1$/g, '$1');
    return t.trim();
  }
  // 改善版: :** や改行 ** や箇条書き記号も消す
  cleanForTTS(text) {
    if (!text) return '';
    let t = text;
    t = t.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}\u{20E3}]/gu, '');
    t = t.replace(/^\s*\*\*\s*$/gm, '');
    t = t.replace(/\*\*\s*\n\s*([\s\S]+?)\s*\n\s*\*\*/g, '$1');
    return t
      .replace(/\*\*\*([\s\S]+?)\*\*\*/g, '$1')
      .replace(/\*\*([\s\S]+?)\*\*/g, (m,p1)=>p1.trim())
      .replace(/\*([^*\n]+?)\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/_([^_]+)_/g, '$1')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^\s*[•\-・]\s+/gm, '') // 箇条書き記号を消す
      .replace(/^[#>\-•・]+\s*/gm, '')
      .replace(/\*/g, '')
      .replace(/　/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  init() {
    if (!this.isSupported) { this.onStatus(t('dynVoiceNotSupported'), 'idle'); this._dbg('[Voice] not supported'); return null; }
    const rec = new this.SpeechRecognition();
    rec.lang = this.lang; rec.continuous = true; rec.interimResults = true;
    rec.onstart = () => { this._finalCount = 0; this._dbg('[Voice] onstart hearing'); if (!this.isSpeaking) this.onStatus(t('dynVoiceListening'), 'hearing');};
    rec.onresult = (event) => {
      if (this.isSpeaking) {
        if (!this.bargeIn) return;
        if (!this._checkBargeIn(event)) return;
      }
      let newFinal = ''; let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0].transcript.trim();
        if (result.isFinal) { if (i >= this._finalCount) { newFinal += transcript; this._finalCount = i + 1;}}
        else interim += transcript;
      }
      const fullFinal = this.removeConsecutiveDuplicates(this.finalBuffer + newFinal);
      if (fullFinal && fullFinal !== this.finalBuffer) {
        this.finalBuffer = fullFinal; this.onFinal(this.finalBuffer);
        if (this.onAutoSend) { clearTimeout(this._autoSendTimer); this._autoSendTimer = setTimeout(() => { if (this.finalBuffer) this.onAutoSend(this.finalBuffer); }, this.autoSendDelay); }
      }
      if (interim) { const cleanedInterim = this.removeConsecutiveDuplicates(interim); this.onInterim(this.finalBuffer + cleanedInterim, cleanedInterim, this.finalBuffer); }
      else if (fullFinal) { this.onInterim(fullFinal, '', fullFinal); }
    };
    rec.onend = () => {
      this._dbg(`[Voice] onend isSpeaking=${this.isSpeaking} isListening=${this.isListening}`);
      if (this.isSpeaking &&!this.bargeIn) return;
      if (this.isListening) { this.onStatus(t('dynVoiceReconnecting'), 'on'); setTimeout(() => { if (this.isListening && (!this.isSpeaking || this.bargeIn)) { try { rec.start();} catch (e) { this._dbg('[Voice] restart fail '+e.message); } } }, this.autoRestartDelay); }
      else { this.onStatus(t('dynVoiceStopped'), 'idle'); }
    };
    rec.onerror = (e) => {
      this._dbg(`[Voice] onerror ${e.error}`); console.error('[Voice]', e);
      if (e.error === 'not-allowed') { this._releaseWakeLock(); this.isListening = false; this.onStatus(t('dynVoiceMicNeeded'), 'idle'); }
      else if ((!this.isSpeaking || this.bargeIn) && this.isListening) { this.onStatus(t('dynVoiceReconnectingError').replace('{error}', e.error), 'on'); setTimeout(() => { if (this.isListening && (!this.isSpeaking || this.bargeIn)) { try { rec.start();} catch {}}}, 800); }
    };
    this.recognition = rec; return rec;
  }
  async start() {
    this._dbg('[Voice] start()');
    if (!this.isSupported) { alert(t('dynVoiceAlertNotSupported')); return false; }
    if (!this.recognition) this.init();
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach(t => t.stop()); this._dbg('[Voice] getUserMedia ok'); }
    catch (e) { this._dbg('[Voice] getUserMedia FAIL '+e.message); alert(t('dynVoiceAlertMicNeeded') + e.message); this.onStatus(t('dynVoiceNoMic'), 'idle'); return false; }
    this._acquireWakeLock();
    this.isListening = true; this.isSpeaking = false; this.finalBuffer = ''; this.lastFinalChunk = ''; this.wasListeningBeforeSpeak = false; clearTimeout(this._autoSendTimer);
    try { this.recognition.start(); this._dbg('[Voice] rec start ok'); } catch (e) { this._dbg('[Voice] rec start FAIL '+e.message); setTimeout(() => { try { this.recognition.start(); } catch {} }, 200); }
    return true;
  }
  stop() { this._dbg('[Voice] stop()'); this._releaseWakeLock(); this.isListening = false; this.isSpeaking = false; this.wasListeningBeforeSpeak = false; clearTimeout(this._autoSendTimer); if (this.recognition) try { this.recognition.stop(); } catch {} this.clearQueue(false); this.onStatus(t('dynVoiceStopped'), 'idle'); }
  speak(text, opts = {}) {
    this._dbg(`[TTS] speak len=${text?.length} "${text?.slice(0,30)}"`);
    const cleaned = this.cleanForTTS(text); if (!cleaned) return;
    this._speakQueue = []; this._currentUtterance = null;
    try { window.speechSynthesis.cancel(); } catch {}
    this._isSpeakingQueue = false; this.isSpeaking = false;
    this.enqueueSpeak(cleaned, opts);
  }
  enqueueSpeak(text, opts = {}) {
    const cleaned = this.cleanForTTS(text); const tx = cleaned.trim(); if (!tx) return;
    this._dbg(`[TTS] enqueue "${tx.slice(0,40)}" q=${this._speakQueue.length} speakingQ=${this._isSpeakingQueue}`);
    this._speakQueue.push({ text: tx, opts });
    if (!this._isSpeakingQueue) {
      this.wasListeningBeforeSpeak = this.isListening;
      this.isSpeaking = true; this._isSpeakingQueue = true;
      if (this.bargeIn) {
        this.onStatus(t('dynVoiceSpeakingBargeIn'), 'speaking');
      } else {
        if (this.isListening && this.recognition) { this.isListening = false; try { this.recognition.stop();} catch {}}
        this.onStatus(t('dynVoiceSpeakingMicOff'), 'speaking');
      }
      this._playNext();
    }
  }
  _playNext() {
    this._dbg(`[TTS] _playNext q=${this._speakQueue.length}`);
    if (this._speakQueue.length === 0) {
      this._dbg('[TTS] queue empty done'); this._isSpeakingQueue = false; this.isSpeaking = false; this._currentUtterance = null;
      if (this.wasListeningBeforeSpeak) { this.isListening = true; this.wasListeningBeforeSpeak = false; this.onStatus(t('dynVoiceStandby'), 'on'); setTimeout(() => { if (this.isListening && !this.isSpeaking && this.recognition) { try { this.recognition.start(); } catch {} } }, 400); }
      else { this.onStatus(t('dynVoiceStopped'), 'idle'); }
      return;
    }
    const { text, opts } = this._speakQueue.shift();
    this._dbg(`[TTS] play "${text.slice(0,40)}" voices=${window.speechSynthesis.getVoices().length}`);
    const uttr = new SpeechSynthesisUtterance(text + '\n'); uttr.lang = opts.lang || this.lang; uttr.rate = opts.rate || 1.1; uttr.pitch = opts.pitch || 1;
  
    const voices = this.getVoices();
    let target = null;
    if (this.preferredVoiceURI) target = voices.find(v => v.voiceURI === this.preferredVoiceURI);
    if (!target) target = voices.find(v => v.lang.startsWith('ja') && v.default) || voices.find(v => v.lang.startsWith('ja')) || voices[0];
    if (target){ uttr.voice = target; uttr.lang = target.lang; }
    
    this._currentUtterance = uttr;
    uttr.onstart = () => { this._dbg(`[TTS] onstart "${text.slice(0,20)}"`); this.isSpeaking = true; this._isSpeakingQueue = true; };
    uttr.onend = () => { this._dbg(`[TTS] onend "${text.slice(0,20)}"`); this._currentUtterance = null; setTimeout(() => this._playNext(), 60); if (opts.onEnd) opts.onEnd(); };
    uttr.onerror = (e) => { this._dbg(`[TTS] onerror ${e.error}`); this._currentUtterance = null; setTimeout(() => this._playNext(), 120); if (opts.onError) opts.onError(e); };
    try { window.speechSynthesis.speak(uttr); } catch (e) { this._dbg('[TTS] speak throw '+e.message); this._playNext(); }
  }
    getVoices(){ return window.speechSynthesis.getVoices(); }
  setPreferredVoice(uri){
    this.preferredVoiceURI = uri;
    try{ localStorage.setItem(this.LS_VOICE, uri); }catch{}
  }
  cancelSpeak() { this.clearQueue(true); }
  setBargeIn(v) { this.bargeIn =!!v; this._dbg('[Voice] bargeIn=' + this.bargeIn);}
  _interruptSpeak() {
    this._dbg('[Voice] BARGE-IN');
    this._speakQueue = [];
    this._currentUtterance = null;
    try { window.speechSynthesis.cancel();} catch {}
    this._isSpeakingQueue = false;
    this.isSpeaking = false;
    this.onStatus(t('dynVoiceInterrupted'), 'hearing');
  }
  _checkBargeIn(event) {
    let heard = '';
    for (let i = event.resultIndex; i < event.results.length; i++) heard += event.results[i][0].transcript;
    const norm = (s) => (s || '').replace(/[\s、。！？・「」『』（）()]/g, '');
    const h = norm(heard);
    if (h.length < 3) return false;
    const spoken = norm((this._currentUtterance? this._currentUtterance.text: '') + this._speakQueue.map(q => q.text).join(''));
    if (spoken && spoken.includes(h)) { this._dbg('[Voice] echo ignored: ' + h); return false;}
    this._interruptSpeak();
    return true;
  }
  clearQueue(restartMic = true) {
    this._dbg(`[TTS] clearQueue restart=${restartMic}`); this._speakQueue = []; this._currentUtterance = null;
    try { window.speechSynthesis.cancel(); } catch {}
    this._isSpeakingQueue = false; this.isSpeaking = false;
    if (restartMic && this.wasListeningBeforeSpeak) { this.isListening = true; this.wasListeningBeforeSpeak = false; setTimeout(() => { if (this.isListening && this.recognition) { try { this.recognition.start(); } catch {} } }, 300); }
  }
  clearBuffer() { this.finalBuffer = ''; this.lastFinalChunk = ''; clearTimeout(this._autoSendTimer); }
}
