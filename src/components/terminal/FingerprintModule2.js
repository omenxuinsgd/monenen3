"use client";
import React, { useState, useEffect, useRef } from 'react';
import { Keyboard, Activity, Settings2, Image as ImageIcon, Loader2, Wifi, WifiOff } from 'lucide-react';

/**
 * FingerprintModule
 * Terintegrasi dengan biometrik API & SignalR.
 * Dioptimalkan untuk menangani dependensi dinamis dan error CORS backend.
 */
const FingerprintModule = ({ data }) => {
  const [logs, setLogs] = useState([]);
  const [nik, setNik] = useState("");
  const [userName, setUserName] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [liveImage, setLiveImage] = useState(null); 
  
  const [mode, setMode] = useState("0");
  const [nMissingFinger, setNMissingFinger] = useState("0");
  const [featureFormat, setFeatureFormat] = useState("0");
  const [imageFormat, setImageFormat] = useState("0");
  
  const [activeInput, setActiveInput] = useState('nik');
  const [isConnected, setIsConnected] = useState(false);

  // Gunakan variabel lingkungan jika ada, jika tidak default ke localhost
  const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:7102";
  const connectionRef = useRef(null);

  // --- INISIALISASI SIGNALR ---
  useEffect(() => {
    const initSignalR = async () => {
      try {
        // Dynamic import untuk mencegah build error jika library belum terinstall
        // Jika di lingkungan browser, coba akses window.signalR jika dimuat via CDN
        let signalR;
        try {
          signalR = await import("@microsoft/signalr");
        } catch (e) {
          signalR = typeof window !== 'undefined' ? window.signalR : null;
        }

        if (!signalR) {
          console.warn("[SIGNALR] Library tidak ditemukan. Pastikan sudah 'npm install @microsoft/signalr'");
          return;
        }

        const connection = new signalR.HubConnectionBuilder()
          .withUrl(`${API_BASE_URL}/fingerprinthub`, {
            // PENTING: Harus sinkron dengan .AllowCredentials() di backend Program.cs
            withCredentials: true 
          })
          .withAutomaticReconnect()
          .build();

        connection.on("PreviewUpdated", (base64) => {
          const imageUrl = `data:image/bmp;base64,${base64}`;
          setLiveImage(imageUrl);
          // Kirim event ke TerminalView untuk update sidebar kiri
          window.dispatchEvent(new CustomEvent('terminal:update-preview', { detail: imageUrl }));
        });

        connection.on("FingerCompleted", (data) => {
          addLog(`Jari #${data.fingerIndex} Berhasil Dipindai (NFIQ: ${data.nfiq})`, 'success');
        });

        connection.on("EnrollSuccess", () => addLog("Pendaftaran Sidik Jari Berhasil!", 'success'));
        connection.on("EnrollFailed", (msg) => addLog(`Gagal Pendaftaran: ${msg}`, 'error'));

        await connection.start();
        console.log("[SIGNALR] Koneksi Berhasil.");
        connectionRef.current = connection;
      } catch (err) {
        console.error("[SIGNALR] Gagal menghubungkan:", err.message);
        
        if (err.message.includes("CORS") || err.message.includes("Failed to fetch")) {
            addLog("Error: Blokir CORS / Server Offline. Cek Program.cs.", "error");
        }
      }
    };

    initSignalR();

    return () => {
      if (connectionRef.current) {
        connectionRef.current.stop();
        connectionRef.current = null;
      }
    };
  }, [API_BASE_URL]);

  const addLog = (message, type = 'info') => {
    const timestamp = new Date().toLocaleTimeString();
    const prefix = type === 'error' ? '[ERROR]' : type === 'success' ? '[SUCCESS]' : '[INFO]';
    setLogs(prev => [`${prefix} ${message} (${timestamp})`, ...prev].slice(0, 50));
  };

  const handleAction = async (endpoint, body = null) => {
    setIsLoading(true);
    try {
      const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : null,
        mode: 'cors'
      });

      if (response.ok) {
        const result = await response.json().catch(() => ({}));
        if (result.success === false) {
          addLog(`Gagal: ${result.message || 'Error Perangkat'}`, 'error');
          return false;
        }
        addLog(`Aksi ${endpoint.split('/').pop()} berhasil`, 'success');
        return true;
      } else {
        const errText = await response.text();
        addLog(`Error: ${response.status} - ${errText}`, 'error');
        return false;
      }
    } catch (error) {
      addLog(`Kesalahan Koneksi / CORS Policy`, 'error');
      console.error("[FETCH ERROR]", error);
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const handleConnectToggle = async () => {
    const endpoint = isConnected ? '/api/fingerprint/closedevice' : '/api/fingerprint/opendevice';
    const success = await handleAction(endpoint);
    if (success) {
      setIsConnected(!isConnected);
      if (isConnected) {
        setLiveImage(null);
        window.dispatchEvent(new CustomEvent('terminal:update-preview', { detail: null }));
      }
    }
  };

  const handleStartCapture = async () => {
    if (parseInt(mode) === 5) {
        addLog("Mode TenFinger tidak didukung untuk StartCapture.", "error");
        return;
    }

    const success = await handleAction('/api/fingerprint/startcapture', {
      mode: parseInt(mode),
      nMissingFinger: parseInt(nMissingFinger)
    });
    
    if (success) {
      setIsCapturing(true);
      setLiveImage(null);
      addLog("Streaming citra biometrik aktif...", "info");
    }
  };

  const handleStopCapture = async () => {
    const success = await handleAction('/api/fingerprint/stopcapture');
    if (success) {
      setIsCapturing(false);
      setLiveImage(null);
      window.dispatchEvent(new CustomEvent('terminal:update-preview', { detail: null }));
      addLog("Operasi dihentikan. Visual dibersihkan.", "info");
    }
  };

  const handleEnroll = () => {
    if (!nik) {
      addLog("User ID / NIK wajib diisi!", "error");
      return;
    }
    handleAction('/api/fingerprint/startenroll', {
      userId: parseInt(nik) || 0,
      missingFinger: parseInt(nMissingFinger),
      captureType: parseInt(mode),
      featureFormat: parseInt(featureFormat)
    });
  };

  const handleKeyClick = (char) => {
    if (activeInput === 'nik') setNik(p => p + char);
    else if (activeInput === 'name') setUserName(p => p + char);
  };

  return (
    <div className="flex-1 p-6 flex flex-col gap-5 overflow-y-auto custom-scrollbar">
      <div className="flex flex-col lg:flex-row gap-10 items-start">
        {/* Unit Visual Lokal */}
        <div className="w-full lg:w-[190px] flex flex-col items-center gap-2 shrink-0">
          <div className="relative w-full aspect-[1.25/1] border-2 border-[#00ffff]/20 bg-zinc-950 overflow-hidden group shadow-2xl rounded-sm">
            {liveImage ? (
                <img src={liveImage} alt="Live Preview" className="w-full h-full object-contain animate-in fade-in duration-200" />
            ) : (
                <div className="w-full h-full relative">
                  <img 
                    src={isConnected ? "https://cdn.dribbble.com/userupload/23642809/file/original-129fd5d25fa96a3437877562aa243ad6.gif" : "https://media1.giphy.com/media/v1.Y2lkPTc5MGI3NjExcm0zcDUyM2Yxazh2ZzJvN3NuaTkxMjh0NHU3djZqemYzbWFvZWp2OSZlcD12MV9pbnRlcm5hbF9naWZfYnlfaWQmY3Q9cw/5Akl9i8YiMbl5RFvGO/giphy.gif"} 
                    alt="Biometric Status" 
                    className={`w-full h-full object-cover transition-all duration-500 ${isConnected ? 'opacity-90' : 'opacity-40 grayscale'}`} 
                  />
                  {!isConnected && <div className="absolute inset-0 flex items-center justify-center pointer-events-none"><span className="text-[8px] bg-black/80 px-2 py-1 border border-red-500/50 text-red-500 font-black uppercase tracking-widest">OFFLINE</span></div>}
                </div>
            )}

            <div className="absolute inset-0 flex flex-col items-end justify-start text-right p-3 pointer-events-none">
              <span className={`text-[9px] font-black uppercase tracking-tighter ${isConnected ? 'text-emerald-400' : 'text-zinc-500'}`}>
                  {isConnected ? 'DEVICE_READY' : 'STANDBY'}
              </span>
              <button 
                disabled={isLoading}
                onClick={handleConnectToggle} 
                className="pointer-events-auto mt-4 px-3 py-1 border-2 text-[8px] font-black uppercase active:scale-95 shadow-lg border-[#00ffff] text-[#00ffff] hover:bg-[#00ffff] hover:text-black transition-all flex items-center gap-1.5"
              >
                {isLoading && <Loader2 size={10} className="animate-spin" />}
                {isConnected ? 'Disconnect' : 'Connect'}
              </button>
            </div>

            {isCapturing && <div className="absolute top-0 left-0 w-full h-[1px] bg-[#00ffff] shadow-[0_0_15px_#00ffff] animate-pixel-scan z-20" />}
          </div>
          <span className="text-[8px] text-[#00ffff]/40 font-bold uppercase tracking-[0.3em]">Scanner_Buffer_v1</span>
        </div>

        {/* Form Kontrol */}
        <div className="flex-1 border-2 border-[#00ffff]/40 bg-zinc-900/60 p-5 relative rounded-sm group flex flex-col justify-start gap-4 shadow-xl">
          <div className="absolute -top-[12px] left-6 bg-white text-black px-4 py-0.5 text-[10px] font-black uppercase z-[50]">Capture Control</div>
          <div className="grid grid-cols-2 gap-x-8 gap-y-3 text-left">
            <div className="space-y-1">
              <label className="text-[9px] text-[#00ffff]/60 font-black uppercase tracking-widest">Mode Capture</label>
              <select value={mode} onChange={(e) => setMode(e.target.value)} className="w-full bg-black border-2 border-[#00ffff]/20 text-[10px] p-2 text-white outline-none focus:border-[#00ffff] font-mono cursor-pointer">
                <option value="0">LeftFinger</option><option value="1">RightFinger</option><option value="2">BothThumb</option><option value="3">OneFinger</option><option value="4">Roll</option><option value="5">TenFinger</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[9px] text-[#00ffff]/60 font-black uppercase tracking-widest">Missing Finger</label>
              <select value={nMissingFinger} onChange={(e) => setNMissingFinger(e.target.value)} className="w-full bg-black border-2 border-[#00ffff]/20 text-[10px] p-2 text-[#00ffff] outline-none font-mono cursor-pointer">
                {[0, 1, 2, 3, 4].map(val => <option key={val} value={val}>{val}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[9px] text-[#00ffff]/60 font-black uppercase tracking-widest">Feature Format</label>
              <select value={featureFormat} onChange={(e) => setFeatureFormat(e.target.value)} className="w-full bg-black border-2 border-[#00ffff]/20 text-[10px] p-2 text-[#00ffff] outline-none">
                <option value="0">ANSI v2004</option><option value="1">ANSI v2009</option><option value="2">ISO v2005</option><option value="3">ISO v2011</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[9px] text-[#00ffff]/60 font-black uppercase tracking-widest">Image Format</label>
              <select value={imageFormat} onChange={(e) => setImageFormat(e.target.value)} className="w-full bg-black border-2 border-[#00ffff]/20 text-[10px] p-2 text-[#00ffff] outline-none">
                <option value="0">RAW</option><option value="1">JPEG</option><option value="2">BMP2000</option><option value="3">WSQ</option>
              </select>
            </div>
          </div>
          <div className="flex gap-4 mt-1">
            <button disabled={!isConnected || isCapturing || isLoading} onClick={handleStartCapture} className={`flex-1 py-2 border-2 font-black uppercase text-[10px] shadow-md transition-all ${isConnected && !isCapturing ? 'bg-zinc-950 border-[#00ffff] text-[#00ffff] hover:bg-[#00ffff] hover:text-black' : 'bg-zinc-900 border-zinc-700 text-zinc-600 cursor-not-allowed'}`}>Start Capture</button>
            <button disabled={!isCapturing || isLoading} onClick={handleStopCapture} className={`flex-1 py-2 border-2 font-black uppercase text-[10px] shadow-md transition-all ${isCapturing ? 'bg-zinc-950 border-[#ff00ff] text-[#ff00ff] hover:bg-[#ff00ff] hover:text-white' : 'bg-zinc-900 border-zinc-700 text-zinc-600 cursor-not-allowed'}`}>Stop Capture</button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-10 min-h-[280px] mb-2">
        <div className="border-2 border-[#00ffff]/20 bg-zinc-950/80 p-4 flex flex-col rounded-sm text-left shadow-lg">
          <div className="flex justify-between items-center border-b border-[#00ffff]/10 pb-1 mb-2 font-black text-[#00ffff]/60 uppercase text-[9px] tracking-widest">
            <span>Registrasi_Data_User</span>
            <Keyboard size={12} className="text-[#00ffff]/30" />
          </div>
          <div className="flex flex-col gap-3 font-mono">
            <input value={nik} onFocus={() => setActiveInput('nik')} onChange={(e) => setNik(e.target.value)} placeholder="User ID / NIK" className="bg-transparent border-b-2 border-[#00ffff]/20 focus:border-[#00ffff] text-[11px] p-1.5 text-[#00ffff] outline-none transition-all" />
            <input value={userName} onFocus={() => setActiveInput('name')} onChange={(e) => setUserName(e.target.value)} placeholder="Nama Lengkap" className="bg-transparent border-b-2 border-[#00ffff]/20 focus:border-[#00ffff] text-[11px] p-1.5 text-[#00ffff] outline-none transition-all" />
          </div>
          <div className="grid grid-cols-10 gap-1 mt-3">
            {[...Array(30)].map((_, i) => <button key={i} onClick={() => handleKeyClick(String.fromCharCode(65 + i))} className="aspect-square border border-[#00ffff]/20 bg-[#00ffff]/5 text-[8px] text-[#00ffff]/60 hover:bg-[#00ffff] hover:text-black font-black transition-all active:scale-90">{String.fromCharCode(65 + i)}</button>)}
          </div>
          <div className="flex gap-3 mt-4">
             <button onClick={handleEnroll} disabled={!isConnected || isLoading} className={`flex-1 py-1.5 border-2 font-black text-[10px] uppercase transition-all ${isConnected ? 'border-[#00ffff] text-[#00ffff] hover:bg-[#00ffff] hover:text-black' : 'border-zinc-700 text-zinc-600'}`}>Enroll Ten Finger</button>
             <button onClick={() => {setNik(""); setUserName("");}} className="flex-1 py-1.5 border-2 border-[#ff00ff]/40 text-[#ff00ff]/60 text-[10px] font-black hover:bg-[#ff00ff] hover:text-white uppercase transition-all">Clear</button>
          </div>
        </div>

        <div className="border-2 border-[#00ffff]/20 bg-black/90 p-4 flex flex-col rounded-sm text-left font-mono text-[11px] overflow-hidden shadow-inner">
          <div className="flex items-center justify-between border-b border-[#00ffff]/10 pb-1.5 mb-2">
            <div className="flex items-center gap-2 text-[#00ffff] uppercase font-black"><Activity size={10} className="animate-pulse" /><span>Biometric_Console</span></div>
            <button onClick={() => setLogs([])} className="text-[8px] hover:text-white opacity-40 uppercase tracking-widest font-black">Flush_Log</button>
          </div>
          <div className="flex-1 overflow-y-auto space-y-1.5 custom-scrollbar pr-2">
            {logs.map((log, idx) => (
              <div key={idx} className="flex gap-3 leading-tight group">
                <span className="opacity-20 shrink-0 w-6">{(logs.length - idx).toString().padStart(2,'0')}</span>
                <span className={`${log.includes('SUCCESS') ? 'text-emerald-400' : log.includes('ERROR') ? 'text-red-500' : 'group-hover:text-white'} transition-colors`}>{log}</span>
              </div>
            ))}
            {isCapturing && <div className="animate-pulse text-[#00ffff] font-black mt-1 uppercase tracking-widest text-[9px]">_Streaming_Data_In_Progress_</div>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default FingerprintModule;