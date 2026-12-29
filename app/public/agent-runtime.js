(function () {
  'use strict';

  function clamp(n, min, max) { n = Number(n); if (!Number.isFinite(n)) n = min; return Math.max(min, Math.min(max, n)); }

  function createAgentRuntime(opts) {
    const tokenMode = String((opts && opts.tokenMode) || 'hemat').toLowerCase();
    const simplePrompt = false; // tool-first: no simple/no-tool mode
    const unlimited = !!(opts && opts.unlimited);
    const cfg = (opts && opts.config) || {};
    const baseMaxSteps = clamp(opts && opts.maxSteps, 1, 9999);
    const baseMaxTools = clamp(opts && opts.maxTools, 1, 9999);

    let maxSteps = baseMaxSteps;
    let maxTools = baseMaxTools;
    if (simplePrompt && !unlimited) {
      maxSteps = Math.min(maxSteps, tokenMode === 'hemat' ? 4 : 6);
      maxTools = Math.min(maxTools, tokenMode === 'hemat' ? 2 : 4);
    } else if (!unlimited && tokenMode === 'hemat') {
      maxSteps = Math.min(maxSteps, 14);
      maxTools = Math.min(maxTools, 24);
    } else if (!unlimited) {
      maxSteps = Math.min(maxSteps, 32);
      maxTools = Math.min(maxTools, 64);
    } else {
      maxSteps = 50;
      maxTools = 100;
    }

    const state = {
      phase: 'running', // running | verifying | finalizing | done | stopped | error
      step: 0,
      toolCount: 0,
      maxSteps,
      maxTools,
      verificationUsed: false,
      noProgressCount: 0,
      errors: [],
      completed: [],
      lastTool: '',
      lastResultSummary: '',
      nextAction: 'mulai',
      fullResults: {},
      fullResultOrder: [],
    };

    function budget() {
      return {
        maxResultChars: tokenMode === 'hemat' ? 4000 : 10000,
        maxKeep: simplePrompt ? 6 : (tokenMode === 'hemat' ? 12 : 28),
        finalMaxTokens: tokenMode === 'hemat' ? 3072 : 6144,
        verifyMaxTools: 1,
      };
    }

    function canVerify() {
      return !simplePrompt && !state.verificationUsed;
    }

    function beginStep() {
      state.step += 1;
      return state.step;
    }

    function shouldEnterVerification() {
      return state.phase === 'running' && (state.step > state.maxSteps || state.toolCount >= state.maxTools) && canVerify();
    }

    function enterVerification() {
      state.verificationUsed = true;
      state.phase = 'verifying';
      state.maxSteps = Math.max(state.maxSteps, state.step);
      state.maxTools = Math.max(state.maxTools, state.toolCount + budget().verifyMaxTools);
      state.nextAction = 'verifikasi singkat lalu jawab final';
    }

    function shouldForceFinalize() {
      return (state.step > state.maxSteps || state.toolCount >= state.maxTools) && !(state.phase === 'running' && canVerify());
    }

    function enterFinalizing() { state.phase = 'finalizing'; state.nextAction = 'jawab final'; }
    function markDone() { state.phase = 'done'; }
    function markStopped() { state.phase = 'stopped'; }
    function markError(msg) { state.phase = 'error'; if (msg) state.errors.push(String(msg).slice(0, 300)); }

    function toolSignature(name, args) {
      let a = '';
      try { a = JSON.stringify(args || {}); } catch { a = String(args || ''); }
      if (a.length > 2000) a = a.slice(0, 2000);
      return String(name || '') + ':' + a;
    }

    function noteToolCall(name, args) {
      const sig = toolSignature(name, args);
      if (state._lastToolSig === sig) state.noProgressCount += 1;
      else state.noProgressCount = 0;
      state._lastToolSig = sig;
      state.lastTool = String(name || state.lastTool || '');
      state.nextAction = 'jalankan tool: ' + String(name || '');
      return sig;
    }

    function noteToolResult(name, resultText) {
      state.toolCount += 1;
      state.lastTool = name;
      state.lastResultSummary = (name + ': ' + String(resultText || '')).slice(0, 400);
      if (!state.completed.includes(name)) state.completed.push(name);
      state.nextAction = 'evaluasi hasil dan lanjutkan seperlunya';
      return state.toolCount;
    }

    function storeFullResult(id, raw) {
      const key = String(id);
      state.fullResults[key] = String(raw || '').slice(0, 200000);
      state.fullResultOrder.push(key);
      while (state.fullResultOrder.length > 30) {
        const old = state.fullResultOrder.shift();
        if (old) delete state.fullResults[old];
      }
    }

    function getFullResult(id, offset, maxChars) {
      const key = String(id || '').trim();
      const raw = state.fullResults[key];
      if (typeof raw !== 'string') return { error: 'Hasil tidak ditemukan / sudah tidak disimpan.', id: key, available_ids: state.fullResultOrder.slice(-20) };
      const start = Math.max(0, parseInt(offset || 0, 10) || 0);
      const lim = clamp(maxChars || 6000, 500, 12000);
      const slice = raw.slice(start, start + lim);
      return { id: key, offset: start, maxChars: lim, totalChars: raw.length, truncated: (start + slice.length) < raw.length, content: slice };
    }

    function pushStateMessage(agentMessages) {
      const st = {
        phase: state.phase,
        step: state.step,
        toolCount: state.toolCount,
        completed: state.completed.slice(-6),
        last_tool: state.lastTool,
        last_result_summary: String(state.lastResultSummary || '').slice(0, 400),
        errors: state.errors.slice(-3),
        next_action: state.nextAction,
      };
      agentMessages.push({ role: 'user', content: '[WORKING_STATE] ' + JSON.stringify(st) + '\nGunakan state ini. Jangan ulangi langkah yang sudah selesai. Jika data cukup, jawab final.' });
    }

    return {
      state,
      budget,
      beginStep,
      shouldEnterVerification,
      enterVerification,
      shouldForceFinalize,
      enterFinalizing,
      markDone,
      markStopped,
      markError,
      toolSignature,
      noteToolCall,
      noteToolResult,
      storeFullResult,
      getFullResult,
      pushStateMessage,
    };
  }

  window.RiaAgentRuntime = { createAgentRuntime };
})();
