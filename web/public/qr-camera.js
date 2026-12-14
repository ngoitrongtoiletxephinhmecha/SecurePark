import './jsqr.js';

const maxFrameSide = 800;
const scanIntervalMs = 150;

export async function readQrFromCamera(video, signal) {
  signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Trình duyệt không thể xử lý hình ảnh từ camera.');

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 } },
    audio: false,
  });
  function stopCamera() {
    video.srcObject = null;
    stream.getTracks().forEach((track) => track.stop());
  }

  try {
    signal.throwIfAborted();
    signal.addEventListener('abort', stopCamera, { once: true });
    video.srcObject = stream;
    await video.play();

    while (!signal.aborted) {
      const { videoWidth, videoHeight } = video;
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && videoWidth && videoHeight) {
        const scale = Math.min(1, maxFrameSide / Math.max(videoWidth, videoHeight));
        const width = Math.max(1, Math.round(videoWidth * scale));
        const height = Math.max(1, Math.round(videoHeight * scale));
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        context.drawImage(video, 0, 0, width, height);
        const frame = context.getImageData(0, 0, width, height);
        const qr = globalThis.jsQR(frame.data, width, height, { inversionAttempts: 'dontInvert' });
        if (qr?.data.trim()) return qr.data.trim();
      }
      await new Promise((resolve) => setTimeout(resolve, scanIntervalMs));
    }
  } finally {
    signal.removeEventListener('abort', stopCamera);
    stopCamera();
  }
}
