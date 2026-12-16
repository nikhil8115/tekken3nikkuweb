(function () {
  "use strict";

  // 1. Tap Web Audio API so 2P WebRTC Host streams live game sound to Player 2
  const audioDestinations = new Map();
  const origConnect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    try {
      if (dest && this.context && dest === this.context.destination) {
        let streamDest = audioDestinations.get(this.context);
        if (!streamDest) {
          streamDest = this.context.createMediaStreamDestination();
          audioDestinations.set(this.context, streamDest);
        }
        origConnect.call(this, streamDest);
      }
    } catch (_) {}
    return origConnect.call(this, dest, ...rest);
  };

  // DOM references
  const romDot = document.getElementById("romDot");
  const romText = document.getElementById("romText");
  const biosDot = document.getElementById("biosDot");
  const biosText = document.getElementById("biosText");
  const pairDot = document.getElementById("pairDot");
  const pairText = document.getElementById("pairText");

  const hostBtn = document.getElementById("hostBtn");
  const joinBtn = document.getElementById("joinBtn");
  const unlockBtn = document.getElementById("unlockBtn");
  const touchModeBtn = document.getElementById("touchModeBtn");
  const fsBtn = document.getElementById("fsBtn");
  const fsTouchBtn = document.getElementById("fsTouchBtn");
  const exitFsBtn = document.getElementById("exitFsBtn");
  const threadsBtn = document.getElementById("threadsBtn");
  const reloadBtn = document.getElementById("reloadBtn");
  const biosInput = document.getElementById("biosInput");
  const localRomInput = document.getElementById("localRomInput");
  const loaderRomInput = document.getElementById("loaderRomInput");

  const pairBar = document.getElementById("pairBar");
  const pairBarInfo = document.getElementById("pairBarInfo");
  const pairCodeValue = document.getElementById("pairCodeValue");
  const copyCodeBtn = document.getElementById("copyCodeBtn");
  const copyLinkBtn = document.getElementById("copyLinkBtn");
  const leavePairBtn = document.getElementById("leavePairBtn");

  const joinModal = document.getElementById("joinModal");
  const joinCodeInput = document.getElementById("joinCodeInput");
  const joinConnectBtn = document.getElementById("joinConnectBtn");
  const joinCancelBtn = document.getElementById("joinCancelBtn");

  const stageShell = document.getElementById("stageShell");
  const gameEl = document.getElementById("game");
  const remoteStage = document.getElementById("remoteStage");
  const remoteVideo = document.getElementById("remoteVideo");
  const unmuteBtn = document.getElementById("unmuteBtn");
  const remoteBadge = document.getElementById("remoteBadge");

  const loaderOverlay = document.getElementById("loaderOverlay");
  const loaderTitle = document.getElementById("loaderTitle");
  const loaderSub = document.getElementById("loaderSub");
  const progressFill = document.getElementById("progressFill");
  const loaderJoinBtn = document.getElementById("loaderJoinBtn");

  const touchPad = document.getElementById("touchPad");
  const padPlayerTag = document.getElementById("padPlayerTag");

  // State
  const urlParams = new URLSearchParams(window.location.search);
  const canUseThreads = Boolean(window.crossOriginIsolated);
  let useThreads = urlParams.get("threads") === "1" && canUseThreads;
  let emulatorBooted = false;
  let emulatorStarted = false;
  let abortChunkLoad = false;
  let activeBlobUrl = null;

  // Unlock All Characters & Modes (Tekken 3 NTSC-U / SLUS-00402)
  const UNLOCK_ALL_CHEATS = [
    ["Unlock All Characters (1/2)", "80097EF0 FFFF"],
    ["Unlock All Characters (2/2)", "30097EF2 001F"],
    ["Unlock All Modes & Costumes (1/2)", "80097EF4 0382"],
    ["Unlock All Modes & Costumes (2/2)", "30097EF6 0005"],
    ["Unlock Theater Endings (1/2)", "80097EF8 FFFF"],
    ["Unlock Theater Endings (2/2)", "30097EFA 001F"],
    ["Unlock Tekken Force", "30097EFD 0009"],
    ["Unlock Tekken Ball", "30097EFE 0001"],
    ["Unlock Tiger & Extra Costumes", "30097F26 0101"]
  ];
  let unlockAllEnabled = localStorage.getItem("tekken3_unlock_all") !== "off";

  function updateUnlockBtn() {
    unlockBtn.textContent = `All Chars: ${unlockAllEnabled ? "On" : "Off"}`;
    unlockBtn.classList.toggle("primary", unlockAllEnabled);
  }

  function applyUnlockCheats(enabled) {
    const emu = window.EJS_emulator;
    if (!emu || !Array.isArray(emu.cheats) || !emu.gameManager) return;
    for (let i = 0; i < emu.cheats.length; i++) {
      if (emu.cheats[i] && emu.cheats[i].is_permanent) {
        emu.cheats[i].checked = Boolean(enabled);
      }
    }
    try {
      emu.updateCheatUI();
      emu.saveSettings();
    } catch (_) {}
  }

  unlockBtn.addEventListener("click", () => {
    unlockAllEnabled = !unlockAllEnabled;
    localStorage.setItem("tekken3_unlock_all", unlockAllEnabled ? "on" : "off");
    updateUnlockBtn();
    applyUnlockCheats(unlockAllEnabled);
  });
  updateUnlockBtn();

  // Touch Pad Mode: auto | on | off
  const isTouchDevice =
    (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) ||
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0;
  let touchMode = localStorage.getItem("tekken3_touch_mode") || "auto";

  function applyTouchMode() {
    const show = touchMode === "on" || (touchMode === "auto" && isTouchDevice);
    touchPad.classList.toggle("visible", show);
    document.body.classList.toggle("custom-touch-active", show);
    const labels = { auto: "Touch: Auto", on: "Touch: On", off: "Touch: Off" };
    touchModeBtn.textContent = labels[touchMode] || "Touch: Auto";
    fsTouchBtn.textContent = show ? "Pad: On" : "Pad: Off";
  }

  function cycleTouchMode() {
    const order = ["auto", "on", "off"];
    touchMode = order[(order.indexOf(touchMode) + 1) % order.length];
    localStorage.setItem("tekken3_touch_mode", touchMode);
    applyTouchMode();
  }

  touchModeBtn.addEventListener("click", cycleTouchMode);
  fsTouchBtn.addEventListener("click", () => {
    const currentlyVisible = touchPad.classList.contains("visible");
    touchMode = currentlyVisible ? "off" : "on";
    localStorage.setItem("tekken3_touch_mode", touchMode);
    applyTouchMode();
  });
  applyTouchMode();

  // Prevent accidental long-press context menu on Android touch pad
  touchPad.addEventListener("contextmenu", (e) => e.preventDefault());

  // Threads toggle (only meaningful when server sends COOP/COEP headers)
  if (!canUseThreads) {
    threadsBtn.style.display = "none";
  } else {
    threadsBtn.textContent = `Threads: ${useThreads ? "On" : "Off"}`;
    threadsBtn.addEventListener("click", () => {
      const next = new URLSearchParams(window.location.search);
      if (useThreads) next.delete("threads");
      else next.set("threads", "1");
      window.location.search = next.toString();
    });
  }

  reloadBtn.addEventListener("click", () => window.location.reload());

  // =========================================================
  // Unified Fullscreen Overlay (works on Android Chrome + Desktop)
  // Fullscreens #stageShell so #touchPad ALWAYS overlays #game / #remoteStage!
  // =========================================================
  let nativeFsEntered = false;

  function triggerEmuResize() {
    if (window.EJS_emulator && typeof window.EJS_emulator.handleResize === "function") {
      try {
        window.EJS_emulator.handleResize();
      } catch (_) {}
    }
  }

  function toggleFullscreen(forceState) {
    const isCurrentlyFs = stageShell.classList.contains("is-fullscreen");
    const enter = typeof forceState === "boolean" ? forceState : !isCurrentlyFs;

    stageShell.classList.toggle("is-fullscreen", enter);

    if (enter) {
      const reqFs =
        stageShell.requestFullscreen ||
        stageShell.webkitRequestFullscreen ||
        stageShell.mozRequestFullScreen;
      if (reqFs) {
        Promise.resolve(reqFs.call(stageShell))
          .then(() => {
            nativeFsEntered = true;
            if (isTouchDevice && screen.orientation && screen.orientation.lock) {
              screen.orientation.lock("landscape").catch(() => {});
            }
          })
          .catch(() => {
            nativeFsEntered = false;
          });
      }
      // Ensure touch pad is visible when controller is enabled on touch screens
      applyTouchMode();
    } else {
      nativeFsEntered = false;
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      if (fsEl) {
        const exitFs = document.exitFullscreen || document.webkitExitFullscreen;
        if (exitFs) Promise.resolve(exitFs.call(document)).catch(() => {});
      }
      try {
        if (screen.orientation && screen.orientation.unlock) {
          screen.orientation.unlock();
        }
      } catch (_) {}
    }

    setTimeout(triggerEmuResize, 60);
    setTimeout(triggerEmuResize, 250);
  }

  fsBtn.addEventListener("click", () => toggleFullscreen(true));
  exitFsBtn.addEventListener("click", () => toggleFullscreen(false));

  function handleFsChange() {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (!fsEl) {
      if (nativeFsEntered) {
        nativeFsEntered = false;
        stageShell.classList.remove("is-fullscreen");
        try {
          if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
        } catch (_) {}
        setTimeout(triggerEmuResize, 60);
      }
    } else if (fsEl !== stageShell && gameEl.contains(fsEl)) {
      // If EmulatorJS somehow entered native fullscreen on an inner element, promote to #stageShell
      const exitFs = document.exitFullscreen || document.webkitExitFullscreen;
      if (exitFs) {
        Promise.resolve(exitFs.call(document))
          .then(() => toggleFullscreen(true))
          .catch(() => {});
      }
    }
  }

  document.addEventListener("fullscreenchange", handleFsChange);
  document.addEventListener("webkitfullscreenchange", handleFsChange);

  // =========================================================
  // Input Routing (1P Local / Host OR 2P Remote Guest)
  // =========================================================
  let netRole = "solo"; // "solo" | "host" | "guest"
  let peer = null;
  let dataConn = null;
  let mediaCall = null;
  let activeCode = "";
  let hostMediaSent = false;
  let hostStreamTimer = null;
  let guestGamepadRaf = null;

  const pressedButtons = new Set();

  function sendInput(index, value) {
    if (netRole === "guest") {
      if (dataConn && dataConn.open) {
        dataConn.send({ type: "input", index, value });
      }
      return;
    }
    const gm = window.EJS_emulator && window.EJS_emulator.gameManager;
    if (gm && gm.functions && typeof gm.simulateInput === "function") {
      try {
        gm.simulateInput(0, index, value);
      } catch (_) {}
    }
  }

  function setButtonState(index, down) {
    const key = Number(index);
    const has = pressedButtons.has(key);
    if (down && !has) {
      pressedButtons.add(key);
      sendInput(key, 1);
    } else if (!down && has) {
      pressedButtons.delete(key);
      sendInput(key, 0);
    }
  }

  function releaseAllButtons() {
    for (const key of Array.from(pressedButtons)) {
      pressedButtons.delete(key);
      sendInput(key, 0);
    }
  }

  // Multi-touch buttons (face + shoulder + start/select)
  const buttonPointers = new Map();
  document.querySelectorAll(".pad-btn[data-btn]").forEach((btn) => {
    const idx = Number(btn.dataset.btn);

    btn.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (btn.setPointerCapture) {
        try {
          btn.setPointerCapture(e.pointerId);
        } catch (_) {}
      }
      buttonPointers.set(e.pointerId, { btn, idx });
      btn.classList.add("active");
      setButtonState(idx, true);
    });

    const endHandler = (e) => {
      const info = buttonPointers.get(e.pointerId);
      if (!info) return;
      buttonPointers.delete(e.pointerId);
      let stillHeld = false;
      for (const item of buttonPointers.values()) {
        if (item.idx === info.idx) {
          stillHeld = true;
          break;
        }
      }
      if (!stillHeld) {
        info.btn.classList.remove("active");
        setButtonState(info.idx, false);
      }
    };

    btn.addEventListener("pointerup", endHandler);
    btn.addEventListener("pointercancel", endHandler);
  });

  // 8-way D-Pad (supports smooth sliding & diagonals for Tekken combos)
  const dpadRing = document.getElementById("dpadRing");
  const dpadDirs = {
    4: dpadRing.querySelector(".dpad-up"),
    5: dpadRing.querySelector(".dpad-down"),
    6: dpadRing.querySelector(".dpad-left"),
    7: dpadRing.querySelector(".dpad-right")
  };
  let dpadPointerId = null;

  function updateDpadFromPoint(clientX, clientY) {
    const rect = dpadRing.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const deadzone = rect.width * 0.12;

    const next = { 4: false, 5: false, 6: false, 7: false };
    if (dist > deadzone) {
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (angle > -157.5 && angle < -22.5) next[4] = true;
      if (angle > 22.5 && angle < 157.5) next[5] = true;
      if (angle > 112.5 || angle < -112.5) next[6] = true;
      if (angle > -67.5 && angle < 67.5) next[7] = true;
    }

    for (const dir of [4, 5, 6, 7]) {
      dpadDirs[dir].classList.toggle("active", next[dir]);
      setButtonState(dir, next[dir]);
    }
  }

  function clearDpad() {
    dpadPointerId = null;
    for (const dir of [4, 5, 6, 7]) {
      dpadDirs[dir].classList.remove("active");
      setButtonState(dir, false);
    }
  }

  dpadRing.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    dpadPointerId = e.pointerId;
    if (dpadRing.setPointerCapture) {
      try {
        dpadRing.setPointerCapture(e.pointerId);
      } catch (_) {}
    }
    updateDpadFromPoint(e.clientX, e.clientY);
  });
  dpadRing.addEventListener("pointermove", (e) => {
    if (e.pointerId !== dpadPointerId) return;
    e.preventDefault();
    updateDpadFromPoint(e.clientX, e.clientY);
  });
  dpadRing.addEventListener("pointerup", (e) => {
    if (e.pointerId === dpadPointerId) clearDpad();
  });
  dpadRing.addEventListener("pointercancel", (e) => {
    if (e.pointerId === dpadPointerId) clearDpad();
  });

  // Guest Mode Keyboard & Gamepad forwarding (runs ONLY while netRole === "guest")
  const guestKeyMap = {
    ArrowUp: 4,
    ArrowDown: 5,
    ArrowLeft: 6,
    ArrowRight: 7,
    KeyX: 0,
    KeyS: 1,
    KeyV: 2,
    Enter: 3,
    KeyZ: 8,
    KeyA: 9,
    KeyQ: 10,
    KeyE: 11,
    Tab: 12,
    KeyR: 13
  };

  window.addEventListener("keydown", (e) => {
    if (netRole !== "guest") return;
    if (document.activeElement && document.activeElement.tagName === "INPUT") return;
    const idx = guestKeyMap[e.code];
    if (idx !== undefined) {
      e.preventDefault();
      setButtonState(idx, true);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (netRole !== "guest") return;
    const idx = guestKeyMap[e.code];
    if (idx !== undefined) {
      e.preventDefault();
      setButtonState(idx, false);
    }
  });

  const prevGamepadState = {};
  function startGuestGamepadLoop() {
    stopGuestGamepadLoop();
    function tick() {
      if (netRole !== "guest") {
        guestGamepadRaf = null;
        return;
      }
      if (navigator.getGamepads) {
        const pads = navigator.getGamepads();
        const pad = pads && Array.from(pads).find((p) => p && p.connected);
        if (pad) {
          const map = {
            0: pad.buttons[0]?.pressed,
            1: pad.buttons[2]?.pressed,
            8: pad.buttons[1]?.pressed,
            9: pad.buttons[3]?.pressed,
            10: pad.buttons[4]?.pressed,
            11: pad.buttons[5]?.pressed,
            12: pad.buttons[6]?.pressed,
            13: pad.buttons[7]?.pressed,
            2: pad.buttons[8]?.pressed,
            3: pad.buttons[9]?.pressed,
            4: pad.buttons[12]?.pressed || (pad.axes[1] || 0) < -0.45,
            5: pad.buttons[13]?.pressed || (pad.axes[1] || 0) > 0.45,
            6: pad.buttons[14]?.pressed || (pad.axes[0] || 0) < -0.45,
            7: pad.buttons[15]?.pressed || (pad.axes[0] || 0) > 0.45
          };
          for (const [idxStr, pressed] of Object.entries(map)) {
            const idx = Number(idxStr);
            const val = Boolean(pressed);
            if (prevGamepadState[idx] !== val) {
              prevGamepadState[idx] = val;
              setButtonState(idx, val);
            }
          }
        }
      }
      guestGamepadRaf = requestAnimationFrame(tick);
    }
    guestGamepadRaf = requestAnimationFrame(tick);
  }

  function stopGuestGamepadLoop() {
    if (guestGamepadRaf !== null) {
      cancelAnimationFrame(guestGamepadRaf);
      guestGamepadRaf = null;
    }
  }

  // =========================================================
  // 2P WebRTC Code Pairing via PeerJS
  // =========================================================
  function generateRoomCode() {
    const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
  }

  function peerIdFromCode(code) {
    return `tk3-${code.trim().toUpperCase()}`;
  }

  function setPairUI(role, statusMsg, code) {
    netRole = role;
    padPlayerTag.textContent = role === "guest" ? "Player 2 (Remote)" : "Player 1";

    if (role === "solo") {
      pairDot.className = "dot";
      pairText.textContent = "2P: Solo";
      pairBar.classList.add("hidden");
      remoteStage.classList.remove("active");
      gameEl.style.display = "";
      hostBtn.disabled = false;
      joinBtn.disabled = false;
      return;
    }

    pairBar.classList.remove("hidden");
    pairCodeValue.textContent = code || "------";
    pairBarInfo.textContent = statusMsg;
    pairText.textContent = statusMsg;
    hostBtn.disabled = true;
    joinBtn.disabled = true;
  }

  function cleanupPairing() {
    releaseAllButtons();
    stopGuestGamepadLoop();
    if (hostStreamTimer !== null) {
      clearInterval(hostStreamTimer);
      hostStreamTimer = null;
    }
    hostMediaSent = false;
    try {
      if (mediaCall) mediaCall.close();
    } catch (_) {}
    try {
      if (dataConn) dataConn.close();
    } catch (_) {}
    try {
      if (peer) peer.destroy();
    } catch (_) {}
    mediaCall = null;
    dataConn = null;
    peer = null;
    activeCode = "";
    remoteVideo.srcObject = null;
    setPairUI("solo", "2P: Solo", "");
  }

  leavePairBtn.addEventListener("click", () => {
    const wasGuest = netRole === "guest";
    cleanupPairing();
    if (wasGuest && !emulatorBooted) {
      window.location.href = window.location.pathname;
    }
  });

  copyCodeBtn.addEventListener("click", () => {
    if (!activeCode) return;
    navigator.clipboard?.writeText(activeCode).then(() => {
      copyCodeBtn.textContent = "Copied!";
      setTimeout(() => (copyCodeBtn.textContent = "Copy Code"), 1400);
    });
  });

  copyLinkBtn.addEventListener("click", () => {
    if (!activeCode) return;
    const invite = `${window.location.origin}${window.location.pathname}?join=${activeCode}`;
    navigator.clipboard?.writeText(invite).then(() => {
      copyLinkBtn.textContent = "Copied Link!";
      setTimeout(() => (copyLinkBtn.textContent = "Copy Invite Link"), 1400);
    });
  });

  function buildHostMediaStream() {
    const canvas = gameEl.querySelector("canvas");
    if (!canvas || !canvas.captureStream) return null;
    const videoStream = canvas.captureStream(isTouchDevice ? 24 : 30);
    const tracks = [...videoStream.getVideoTracks()];

    for (const dest of audioDestinations.values()) {
      for (const t of dest.stream.getAudioTracks()) {
        tracks.push(t);
      }
    }
    return new MediaStream(tracks);
  }

  function tryStartHostStream() {
    if (netRole !== "host" || !peer || !dataConn || !dataConn.open || hostMediaSent) return;
    const stream = buildHostMediaStream();
    if (!stream) return;
    hostMediaSent = true;
    if (hostStreamTimer !== null) {
      clearInterval(hostStreamTimer);
      hostStreamTimer = null;
    }
    mediaCall = peer.call(dataConn.peer, stream);
    pairDot.className = "dot live";
    pairText.textContent = `2P Live • ${activeCode}`;
    pairBarInfo.textContent = "Player 2 connected & receiving live video/audio!";
  }

  function startHostRoom() {
    if (typeof window.Peer !== "function") {
      alert("PeerJS failed to load. Check internet connection.");
      return;
    }
    cleanupPairing();
    activeCode = generateRoomCode();
    setPairUI("host", "Creating 2P room...", activeCode);

    peer = new window.Peer(peerIdFromCode(activeCode), { debug: 1 });

    peer.on("open", () => {
      pairDot.className = "dot ok";
      pairBarInfo.textContent = "Share this code with Player 2:";
      pairText.textContent = `2P Room: ${activeCode}`;
    });

    peer.on("connection", (conn) => {
      if (dataConn && dataConn.open) {
        conn.close();
        return;
      }
      dataConn = conn;
      hostMediaSent = false;

      conn.on("open", () => {
        pairDot.className = "dot live";
        pairBarInfo.textContent = "Player 2 paired! Starting video stream...";
        tryStartHostStream();
        if (!hostMediaSent && hostStreamTimer === null) {
          hostStreamTimer = setInterval(tryStartHostStream, 800);
        }
      });

      conn.on("data", (msg) => {
        if (!msg || msg.type !== "input") return;
        const gm = window.EJS_emulator && window.EJS_emulator.gameManager;
        if (gm && gm.functions && typeof gm.simulateInput === "function") {
          try {
            gm.simulateInput(1, Number(msg.index), Number(msg.value) ? 1 : 0);
          } catch (_) {}
        }
      });

      conn.on("close", () => {
        hostMediaSent = false;
        if (hostStreamTimer !== null) {
          clearInterval(hostStreamTimer);
          hostStreamTimer = null;
        }
        dataConn = null;
        pairDot.className = "dot ok";
        pairBarInfo.textContent = "Player 2 disconnected. Waiting for reconnect...";
        pairText.textContent = `2P Room: ${activeCode}`;
      });
    });

    peer.on("error", (err) => {
      pairDot.className = "dot";
      pairBarInfo.textContent = `Room error: ${err.type || err.message}`;
    });
  }

  function joinRoomWithCode(rawCode) {
    const code = (rawCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 4) {
      alert("Enter a valid pairing code.");
      return;
    }
    if (typeof window.Peer !== "function") {
      alert("PeerJS failed to load. Check internet connection.");
      return;
    }

    abortChunkLoad = true;
    loaderOverlay.classList.add("hidden");
    joinModal.classList.add("hidden");

    cleanupPairing();
    activeCode = code;
    setPairUI("guest", `Connecting to ${code}...`, code);
    gameEl.style.display = "none";
    remoteStage.classList.add("active");
    remoteBadge.textContent = `Connecting to ${code}...`;

    peer = new window.Peer(undefined, { debug: 1 });

    peer.on("open", () => {
      dataConn = peer.connect(peerIdFromCode(code), { reliable: true });
      dataConn.on("open", () => {
        pairDot.className = "dot live";
        pairBarInfo.textContent = "Paired as Player 2! Waiting for Host video...";
        pairText.textContent = `2P Guest • ${code}`;
        remoteBadge.textContent = "Player 2 • Waiting for Host game...";
        applyTouchMode();
        startGuestGamepadLoop();
      });
      dataConn.on("close", () => {
        stopGuestGamepadLoop();
        remoteBadge.textContent = "Host disconnected";
        pairBarInfo.textContent = "Host disconnected.";
      });
    });

    peer.on("call", (call) => {
      mediaCall = call;
      call.answer();
      call.on("stream", (remoteStream) => {
        remoteVideo.srcObject = remoteStream;
        remoteBadge.textContent = `Player 2 • Live (${code})`;
        pairBarInfo.textContent = "Playing live as Player 2!";
        remoteVideo.muted = false;
        remoteVideo.play().catch(() => {
          remoteVideo.muted = true;
          remoteVideo.play().catch(() => {});
          unmuteBtn.style.display = "inline-block";
        });
      });
    });

    peer.on("error", (err) => {
      remoteBadge.textContent = `Error: ${err.type || err.message}`;
      pairBarInfo.textContent = `Connection failed: ${err.type || err.message}`;
    });
  }

  unmuteBtn.addEventListener("click", () => {
    remoteVideo.muted = false;
    remoteVideo.play().catch(() => {});
    unmuteBtn.style.display = "none";
  });

  hostBtn.addEventListener("click", startHostRoom);
  joinBtn.addEventListener("click", () => {
    joinModal.classList.remove("hidden");
    joinCodeInput.focus();
  });
  loaderJoinBtn.addEventListener("click", () => {
    joinModal.classList.remove("hidden");
    joinCodeInput.focus();
  });
  joinCancelBtn.addEventListener("click", () => joinModal.classList.add("hidden"));
  joinConnectBtn.addEventListener("click", () => joinRoomWithCode(joinCodeInput.value));
  joinCodeInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") joinRoomWithCode(joinCodeInput.value);
  });

  // =========================================================
  // EmulatorJS Boot & GitHub Pages Chunked ROM Loader
  // =========================================================
  function patchEmulatorMemoryAndFullscreen() {
    const emu = window.EJS_emulator;
    if (emu) {
      // Route EmulatorJS's own toolbar fullscreen button through our #stageShell fullscreen
      // so Android touch controls stay overlaid on top of the game.
      emu.toggleFullscreen = (enter) => {
        toggleFullscreen(typeof enter === "boolean" ? enter : undefined);
      };
    }

    // Allow EJS_externalFiles raw ArrayBuffers to write directly into Emscripten FS
    if (window.EJS_GameManager && !window.EJS_GameManager.prototype.__tk3Patched) {
      const origWrite = window.EJS_GameManager.prototype.writeFile;
      window.EJS_GameManager.prototype.writeFile = function (path, data) {
        const view = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
        return origWrite.call(this, path, view);
      };
      window.EJS_GameManager.prototype.__tk3Patched = true;
    }

    // Optimize EmulatorJS decompression worker: transfer buffer (zero copy) + terminate worker on finish
    if (window.EJS_COMPRESSION && !window.EJS_COMPRESSION.prototype.__tk3Patched) {
      window.EJS_COMPRESSION.prototype.decompressFile = function (method, data, updateMsg, fileCbFunc) {
        return new Promise(async (callback) => {
          const file = await this.getWorkerFile(method);
          const workerUrl = URL.createObjectURL(file);
          const worker = new Worker(workerUrl);
          const files = {};
          worker.onmessage = (ev) => {
            if (!ev.data) return;
            if (ev.data.t === 4) {
              const pg = ev.data;
              const num = Math.floor((pg.current / pg.total) * 100);
              if (!isNaN(num)) updateMsg(" " + num.toString() + "%", true);
            } else if (ev.data.t === 2) {
              if (typeof fileCbFunc === "function") {
                fileCbFunc(ev.data.file, ev.data.data);
                files[ev.data.file] = true;
              } else {
                files[ev.data.file] = ev.data.data;
              }
            } else if (ev.data.t === 1) {
              worker.terminate();
              URL.revokeObjectURL(workerUrl);
              callback(files);
            }
          };
          if (data && data.buffer && data.byteOffset === 0 && data.byteLength === data.buffer.byteLength) {
            worker.postMessage(data, [data.buffer]);
          } else {
            worker.postMessage(data);
          }
        });
      };
      window.EJS_COMPRESSION.prototype.__tk3Patched = true;
    }
  }

  function launchEmulator(gameUrl, coreName, biosUrl, externalFiles) {
    if (emulatorBooted) return;
    emulatorBooted = true;
    loaderOverlay.classList.add("hidden");

    window.EJS_player = "#game";
    window.EJS_core = coreName;
    window.EJS_gameName = "Tekken 3";
    window.EJS_gameUrl = gameUrl;
    if (externalFiles) {
      window.EJS_externalFiles = externalFiles;
    }
    window.EJS_pathtodata = "https://cdn.emulatorjs.org/stable/data/";
    window.EJS_color = "#e12d39";
    window.EJS_startOnLoaded = true;
    window.EJS_CacheLimit = 0;
    window.EJS_threads = useThreads;
    window.EJS_cheats = UNLOCK_ALL_CHEATS;
    window.EJS_VirtualGamepadSettings = [];
    window.EJS_defaultOptions = {
      vsync: isTouchDevice ? "disabled" : "enabled",
      rewindEnabled: "disabled",
      fps: "hide"
    };
    if (biosUrl) {
      window.EJS_biosUrl = biosUrl;
    }

    window.EJS_defaultControls = {
      0: {
        0: { value: "x", value2: "BUTTON_2" },
        1: { value: "s", value2: "BUTTON_4" },
        2: { value: "v", value2: "SELECT" },
        3: { value: "enter", value2: "START" },
        4: { value: "up arrow", value2: "DPAD_UP" },
        5: { value: "down arrow", value2: "DPAD_DOWN" },
        6: { value: "left arrow", value2: "DPAD_LEFT" },
        7: { value: "right arrow", value2: "DPAD_RIGHT" },
        8: { value: "z", value2: "BUTTON_1" },
        9: { value: "a", value2: "BUTTON_3" },
        10: { value: "q", value2: "LEFT_TOP_SHOULDER" },
        11: { value: "e", value2: "RIGHT_TOP_SHOULDER" },
        12: { value: "tab", value2: "LEFT_BOTTOM_SHOULDER" },
        13: { value: "r", value2: "RIGHT_BOTTOM_SHOULDER" }
      },
      1: {
        0: { value: "n", value2: "BUTTON_2" },
        1: { value: "u", value2: "BUTTON_4" },
        2: { value: "backspace", value2: "SELECT" },
        3: { value: "space", value2: "START" },
        4: { value: "i", value2: "DPAD_UP" },
        5: { value: "k", value2: "DPAD_DOWN" },
        6: { value: "j", value2: "DPAD_LEFT" },
        7: { value: "l", value2: "DPAD_RIGHT" },
        8: { value: "m", value2: "BUTTON_1" },
        9: { value: "o", value2: "BUTTON_3" },
        10: { value: "7", value2: "LEFT_TOP_SHOULDER" },
        11: { value: "9", value2: "RIGHT_TOP_SHOULDER" },
        12: { value: "8", value2: "LEFT_BOTTOM_SHOULDER" },
        13: { value: "0", value2: "RIGHT_BOTTOM_SHOULDER" }
      },
      2: {},
      3: {}
    };

    window.EJS_ready = () => {
      patchEmulatorMemoryAndFullscreen();
    };

    window.EJS_onGameStart = () => {
      emulatorStarted = true;
      patchEmulatorMemoryAndFullscreen();
      applyUnlockCheats(unlockAllEnabled);
      setTimeout(() => applyUnlockCheats(unlockAllEnabled), 600);
      tryStartHostStream();
      // Free assembled ROM Blob URL once EmulatorJS has written it to Emscripten MEMFS
      if (activeBlobUrl) {
        const toRevoke = activeBlobUrl;
        activeBlobUrl = null;
        setTimeout(() => URL.revokeObjectURL(toRevoke), 3000);
      }
    };

    // Patch EJS_GameManager & EJS_COMPRESSION the instant emulator.min.js defines them (before startOnLoad runs)
    if (!window.EmulatorJS) {
      let _emuClass;
      Object.defineProperty(window, "EmulatorJS", {
        configurable: true,
        get() {
          return _emuClass;
        },
        set(val) {
          _emuClass = val;
          delete window.EmulatorJS;
          window.EmulatorJS = val;
          patchEmulatorMemoryAndFullscreen();
        }
      });
    } else {
      patchEmulatorMemoryAndFullscreen();
    }

    const loader = document.createElement("script");
    loader.src = "https://cdn.emulatorjs.org/stable/data/loader.js";
    document.body.appendChild(loader);
  }

  async function downloadChunkedRom(manifest, biosUrl) {
    loaderOverlay.classList.remove("hidden");
    loaderTitle.textContent = "Downloading Tekken 3 for Browser...";
    const total = manifest.totalSize;
    const buffers = new Array(manifest.parts.length);
    let received = 0;

    let nextIdx = 0;
    const concurrency = isTouchDevice ? 3 : 4;

    async function worker() {
      while (nextIdx < manifest.parts.length) {
        if (abortChunkLoad) return;
        const i = nextIdx++;
        const part = manifest.parts[i];
        const res = await fetch(part.path);
        if (!res.ok) throw new Error(`Chunk ${part.path} failed (${res.status})`);
        const ab = await res.arrayBuffer();
        buffers[i] = ab;
        received += ab.byteLength;
        const pct = Math.min(100, Math.round((received / total) * 100));
        progressFill.style.width = `${pct}%`;
        const mbDone = (received / (1024 * 1024)).toFixed(1);
        const mbTotal = (total / (1024 * 1024)).toFixed(1);
        loaderSub.textContent = `${pct}% • ${mbDone} / ${mbTotal} MB (${i + 1}/${manifest.parts.length} chunks)`;
      }
    }

    await Promise.all(Array.from({ length: concurrency }, worker));
    if (abortChunkLoad) return;

    loaderTitle.textContent = "Preparing PlayStation Disc...";
    loaderSub.textContent = "Launching PCSX-ReARMed WebAssembly core...";
    const blob = new Blob(buffers, { type: "application/zip" });
    buffers.length = 0;
    if (activeBlobUrl) URL.revokeObjectURL(activeBlobUrl);
    activeBlobUrl = URL.createObjectURL(blob);
    launchEmulator(activeBlobUrl, "psx", biosUrl);
  }

  function handleLocalRomFile(file, biosUrl) {
    if (!file) return;
    const ext = file.name.split(".").pop().toLowerCase();
    const core = ext === "chd" ? "mednafen_psx_hw" : "psx";
    if (activeBlobUrl) URL.revokeObjectURL(activeBlobUrl);
    activeBlobUrl = URL.createObjectURL(file);
    romDot.className = "dot ok";
    romText.textContent = `${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB)`;
    if (core === "psx" && !biosUrl) {
      biosDot.className = "dot ok";
      biosText.textContent = "BIOS: Built-in HLE (PCSX-ReARMed)";
    }
    if (emulatorBooted) {
      alert("Reload the page first if a game is already running, then pick the file.");
      return;
    }
    launchEmulator(activeBlobUrl, core, biosUrl);
  }

  async function boot() {
    let customBiosUrl = sessionStorage.getItem("tekken3_bios_b64") || null;
    const savedBiosName = sessionStorage.getItem("tekken3_bios_name");
    if (customBiosUrl) {
      biosDot.className = "dot ok";
      biosText.textContent = `BIOS: ${savedBiosName || "Custom .bin"}`;
    }

    biosInput.addEventListener("change", (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        sessionStorage.setItem("tekken3_bios_name", file.name);
        sessionStorage.setItem("tekken3_bios_b64", reader.result);
        window.location.reload();
      };
      reader.readAsDataURL(file);
    });

    localRomInput.addEventListener("change", (ev) => {
      handleLocalRomFile(ev.target.files && ev.target.files[0], customBiosUrl);
    });
    loaderRomInput.addEventListener("change", (ev) => {
      handleLocalRomFile(ev.target.files && ev.target.files[0], customBiosUrl);
    });

    const joinParam = urlParams.get("join");
    if (joinParam) {
      romDot.className = "dot live";
      romText.textContent = "2P Guest Stream Mode";
      joinRoomWithCode(joinParam);
      return;
    }

    // 1) Try local Node.js server (/api/status) only on localhost so GitHub Pages gets zero 404s
    let localStatus = null;
    if (["localhost", "127.0.0.1"].includes(window.location.hostname)) {
      try {
        const res = await fetch("api/status", { cache: "no-store" });
        if (res.ok) {
          const ct = res.headers.get("content-type") || "";
          if (ct.includes("application/json")) {
            localStatus = await res.json();
          }
        }
      } catch (_) {}
    }

    if (localStatus && localStatus.discReady) {
      const mb = (localStatus.romSize / (1024 * 1024)).toFixed(1);
      romDot.className = "dot ok";
      romText.textContent = `${localStatus.romName} (${mb} MB)`;
      if (!customBiosUrl && localStatus.biosFound && localStatus.biosName) {
        customBiosUrl = `bios/${encodeURIComponent(localStatus.biosName)}`;
        biosDot.className = "dot ok";
        biosText.textContent = `BIOS: ${localStatus.biosName}`;
      } else if (!customBiosUrl) {
        biosDot.className = "dot ok";
        biosText.textContent = "BIOS: Built-in HLE (PCSX-ReARMed)";
      }
      launchEmulator("rom/tekken3.cue", "psx", customBiosUrl, { "/tekken3.bin": "rom/tekken3.bin" });
      return;
    }

    // 2) Static / GitHub Pages mode: check rom/manifest.json
    try {
      const mRes = await fetch("rom/manifest.json", { cache: "no-store" });
      if (mRes.ok) {
        const manifest = await mRes.json();
        const mb = (manifest.totalSize / (1024 * 1024)).toFixed(1);
        romDot.className = "dot ok";
        romText.textContent = `${manifest.fileName} (${mb} MB)`;
        if (!customBiosUrl) {
          biosDot.className = "dot ok";
          biosText.textContent = "BIOS: Built-in HLE (PCSX-ReARMed)";
        }
        await downloadChunkedRom(manifest, customBiosUrl);
        return;
      }
    } catch (_) {}

    if (localStatus && localStatus.chdFound) {
      romDot.className = "dot ok";
      romText.textContent = `${localStatus.romName}`;
      launchEmulator("rom/tekken3.chd", "mednafen_psx_hw", customBiosUrl);
      return;
    }

    romText.textContent = "No hosted ROM found";
    loaderOverlay.classList.remove("hidden");
    loaderTitle.textContent = "Select Tekken 3 Game File or Join 2P";
    loaderSub.textContent =
      "Pick a local .zip / .bin / .chd file, or click Join 2P Room to play on a friend's hosted room.";
  }

  boot();
})();
