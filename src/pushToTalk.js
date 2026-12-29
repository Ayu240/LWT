
const RAMP_SECONDS = 0.015;
const DIRECTIONS = ['1to2', '2to1'];

function isEditableElement(target) {
  if (!target || !(target instanceof Element)) return false;

  const tag = target.tagName;

  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.hasAttribute('contenteditable')
  );
}

export function createPushToTalkController({
  audioEngine,
  onStateChange = () => {},
}) {
  const activeSources = {
    '1to2': new Set(),
    '2to1': new Set(),
  };

  // Only one direction can speak at a time.
  let activeDirection = null;

  function applyGain(direction, open) {
    const gainNode = audioEngine.getGainNode(direction);
    const context = audioEngine.getContext(direction);

    if (!gainNode || !context || context.state === 'closed') return;

    const now = context.currentTime;

    gainNode.gain.cancelScheduledValues(now);
    gainNode.gain.setValueAtTime(gainNode.gain.value, now);
    gainNode.gain.linearRampToValueAtTime(
      open ? 1 : 0,
      now + RAMP_SECONDS
    );
  }

  function emit(direction) {
    onStateChange(
      direction,
      activeSources[direction].size > 0
    );
  }

  function press(direction, source = 'pointer') {
    if (!audioEngine.isRunning()) return false;
    if (!activeSources[direction]) return false;

    // Block the other user while someone is speaking.
    if (activeDirection && activeDirection !== direction) {
      return false;
    }

    const wasActive = activeSources[direction].size > 0;

    activeSources[direction].add(source);

    if (!wasActive) {
      activeDirection = direction;

      const ctx = audioEngine.getContext(direction);

      if (ctx?.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      applyGain(direction, true);
      emit(direction);
    }

    return true;
  }

  function release(direction, source = 'pointer') {
    if (!activeSources[direction]) return false;

    if (!activeSources[direction].delete(source)) {
      return false;
    }

    if (activeSources[direction].size === 0) {
      applyGain(direction, false);
      emit(direction);

      if (activeDirection === direction) {
        activeDirection = null;
      }
    }

    return true;
  }

  function releaseAll() {
    DIRECTIONS.forEach((direction) => {
      activeSources[direction].clear();
      applyGain(direction, false);
      emit(direction);
    });

    activeDirection = null;
  }

  function isActive(direction) {
    return Boolean(activeSources[direction]?.size > 0);
  }

  function bindButton(buttonEl, direction) {
    const activePointerIds = new Set();

    const onPointerDown = (event) => {
      if (buttonEl.disabled) return;

      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }

      event.preventDefault();

      activePointerIds.add(event.pointerId);

      try {
        buttonEl.setPointerCapture(event.pointerId);
      } catch {}

      press(direction, `pointer-${event.pointerId}`);
    };

    const endPointer = (event) => {
      if (!activePointerIds.has(event.pointerId)) return;

      activePointerIds.delete(event.pointerId);

      release(direction, `pointer-${event.pointerId}`);
    };

    const onContextMenu = (event) => {
      event.preventDefault();
    };

    buttonEl.addEventListener('pointerdown', onPointerDown);
    buttonEl.addEventListener('pointerup', endPointer);
    buttonEl.addEventListener('pointercancel', endPointer);
    buttonEl.addEventListener('lostpointercapture', endPointer);
    buttonEl.addEventListener('contextmenu', onContextMenu);

    return () => {
      buttonEl.removeEventListener('pointerdown', onPointerDown);
      buttonEl.removeEventListener('pointerup', endPointer);
      buttonEl.removeEventListener('pointercancel', endPointer);
      buttonEl.removeEventListener('lostpointercapture', endPointer);
      buttonEl.removeEventListener('contextmenu', onContextMenu);
    };
  }

  function bindKeyboard(codeMap) {
    const reverseMap = Object.entries(codeMap).reduce(
      (acc, [direction, code]) => {
        acc[code] = direction;
        return acc;
      },
      {}
    );

    const onKeyDown = (event) => {
      if (
        event.repeat ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      ) {
        return;
      }

      if (isEditableElement(event.target)) return;

      const direction = reverseMap[event.code];

      if (!direction || !audioEngine.isRunning()) return;

      event.preventDefault();

      press(direction, `key-${event.code}`);
    };

    const onKeyUp = (event) => {
      const direction = reverseMap[event.code];

      if (direction) {
        release(direction, `key-${event.code}`);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }

  return {
    press,
    release,
    releaseAll,
    isActive,
    bindButton,
    bindKeyboard,
  };
}
