import { Camera, type CameraView } from 'expo-camera';
import { useRef, useState } from 'react';

type Phase = 'idle' | 'requesting' | 'starting' | 'ready' | 'capturing';

export function useCardCamera(initialPhoto: string | null = null) {
  const cameraRef = useRef<CameraView>(null);
  const pending = useRef(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [photoUri, setPhotoUri] = useState<string | null>(initialPhoto);
  const [message, setMessage] = useState('');

  async function openCamera() {
    if (pending.current || phase !== 'idle') return;
    pending.current = true;
    setPhase('requesting');
    setMessage('');
    try {
      const permission = await Camera.requestCameraPermissionsAsync();
      if (permission.granted) {
        setPhase('starting');
      } else {
        setMessage('カメラの使用が許可されていません。撮影するには端末の設定でカメラを許可してください。');
        setPhase('idle');
      }
    } catch {
      handleMountError();
    } finally {
      pending.current = false;
    }
  }

  function handleMountError() {
    setMessage('カメラを起動できませんでした。もう一度お試しください。');
    setPhase('idle');
  }

  async function takePhoto() {
    const camera = cameraRef.current;
    if (!camera || pending.current || phase !== 'ready') return;
    pending.current = true;
    setPhase('capturing');
    setMessage('');
    try {
      const photo = await camera.takePictureAsync({ quality: 0.9 });
      if (cameraRef.current === camera) {
        setPhotoUri(photo.uri);
        setPhase('idle');
      }
    } catch {
      if (cameraRef.current === camera) {
        setMessage('撮影できませんでした。もう一度シャッターを押してください。');
        setPhase('ready');
      }
    } finally {
      pending.current = false;
    }
  }

  function cancel() {
    if (pending.current) return;
    setMessage('');
    setPhase('idle');
  }

  return {
    cameraRef, phase, photoUri, message, openCamera, takePhoto, cancel, handleMountError,
    live: phase === 'starting' || phase === 'ready' || phase === 'capturing',
    onReady: () => setPhase(current => current === 'starting' ? 'ready' : current),
  };
}
