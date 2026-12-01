import React, { useEffect, useState, useRef } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useStore } from '../store/useStore';
import {
  ArrowLeft,
  Zap,
  ZapOff,
  Camera,
  Keyboard,
  RotateCcw,
  Search,
  X,
  Package,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import ProductSpecStockBadges from '../components/ProductSpecStockBadges';

export default function ScannerPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { products } = useStore();
  const productsRef = useRef(products);
  const returnTo = searchParams.get('returnTo') || '';

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  const [scannedResult, setScannedResult] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [maxZoom, setMaxZoom] = useState(1);
  const [supportsZoom, setSupportsZoom] = useState(false);
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [photoErrorMsg, setPhotoErrorMsg] = useState<string | null>(null);
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isRoutingRef = useRef(false);

  const isCameraReadyRef = useRef(false);
  const startingRef = useRef(false);
  const isMountedRef = useRef(true);

  const filteredProducts = React.useMemo(() => {
    if (!manualCode.trim()) return products.slice(0, 8);
    const q = manualCode.trim().toLowerCase();
    return products.filter(p =>
      (p.name && p.name.toLowerCase().includes(q)) ||
      (p.barcode && p.barcode.toLowerCase().includes(q)) ||
      (p.product_id && p.product_id.toLowerCase().includes(q))
    ).slice(0, 8);
  }, [products, manualCode]);

  useEffect(() => {
    isMountedRef.current = true;

    const qrCodeSuccessCallback = (decodedText: string) => {
      processText(decodedText);
    };

    const config = {
      fps: 15,
      qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
        const size = Math.min(viewfinderWidth, viewfinderHeight) * 0.75;
        return { width: Math.max(size, 240), height: Math.max(size * 0.55, 140) };
      },
      experimentalFeatures: {
        useBarCodeDetectorIfSupported: false
      },
      formatsToSupport: [
        Html5QrcodeSupportedFormats.QR_CODE,
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.ITF
      ],
      videoConstraints: {
        facingMode: { ideal: "environment" },
        // @ts-ignore
        focusMode: "continuous"
      }
    };

    const initScanner = async () => {
      if (startingRef.current || !isMountedRef.current) return;
      startingRef.current = true;
      setIsCameraReady(false);
      isCameraReadyRef.current = false;
      setErrorMsg(null);

      try {
        let attempts = 0;
        while (attempts < 15 && (!document.getElementById("qr-reader") || document.getElementById("qr-reader")?.clientWidth === 0)) {
          await new Promise(r => setTimeout(r, 150));
          attempts++;
        }

        if (!isMountedRef.current) {
          startingRef.current = false;
          return;
        }

        if (!html5QrCodeRef.current) {
          html5QrCodeRef.current = new Html5Qrcode("qr-reader");
        }
        const html5QrCode = html5QrCodeRef.current;

        if (html5QrCode.isScanning) {
          try {
            await html5QrCode.stop();
            await new Promise(r => setTimeout(r, 300));
          } catch (e) {
            console.warn("Pre-init stop failed", e);
          }
        }

        let started = false;
        const shouldContinue = () => isMountedRef.current && !started;

        if (shouldContinue()) {
          try {
            const cameras = await Html5Qrcode.getCameras().catch(() => []);
            if (cameras && cameras.length > 0 && isMountedRef.current) {
              const backCam = cameras.find(c => /back|rear|environment|外置|後置|0/i.test(c.label));
              const camId = backCam ? backCam.id : cameras[cameras.length - 1].id;
              await html5QrCode.start(camId, config, qrCodeSuccessCallback, () => {});
              started = true;
            }
          } catch (e) {
            console.warn("getCameras strategy notice:", e);
          }
        }

        if (shouldContinue()) {
          try {
            await html5QrCode.start({ facingMode: "environment" }, config, qrCodeSuccessCallback, () => {});
            started = true;
          } catch (e) {
            console.warn("Environment facingMode notice:", e);
          }
        }

        if (shouldContinue()) {
          try {
            await html5QrCode.start({ facingMode: "user" }, config, qrCodeSuccessCallback, () => {});
            started = true;
          } catch (e) {
            console.warn("User facingMode notice:", e);
          }
        }

        if (shouldContinue()) {
          try {
            // @ts-ignore
            await html5QrCode.start(true, config, qrCodeSuccessCallback, () => {});
            started = true;
          } catch (e) {
            console.warn("Generic camera start notice:", e);
          }
        }

        if (!started && isMountedRef.current) {
          setErrorMsg("未能啟動即時相機。可能是權限未授權、無相機設備或處於受限預覽環境。您仍可透過「拍照辨識」或「手動輸入」進行操作。");
          return;
        }

        if (!isMountedRef.current) {
          if (html5QrCode.isScanning) {
            await html5QrCode.stop().catch(() => {});
          }
          startingRef.current = false;
          return;
        }

        setIsCameraReady(true);
        isCameraReadyRef.current = true;

        try {
          const track = html5QrCode.getRunningTrack();
          const capabilities = track.getCapabilities() as any;
          if (capabilities && capabilities.zoom) {
            setSupportsZoom(true);
            setMaxZoom(capabilities.zoom.max || 1);
            setZoom(capabilities.zoom.min || 1);
          }
        } catch (e) {
          console.warn("Could not detect zoom capabilities", e);
        }
      } catch (err: any) {
        console.warn("Scanner initialization notice:", err?.message || err);
        if (isMountedRef.current) {
          setErrorMsg(err instanceof Error ? err.message : "相機啟動異常");
        }
      } finally {
        startingRef.current = false;
      }
    };

    initScanner();

    return () => {
      isMountedRef.current = false;
      if (html5QrCodeRef.current && html5QrCodeRef.current.isScanning) {
        html5QrCodeRef.current.stop().catch(() => {});
      }
    };
  }, [navigate, returnTo, retryCount]);

  const toggleTorch = async () => {
    if (html5QrCodeRef.current && isCameraReady) {
      try {
        const newTorchState = !torchOn;
        await html5QrCodeRef.current.applyVideoConstraints({
          // @ts-ignore
          advanced: [{ torch: newTorchState }]
        });
        setTorchOn(newTorchState);
      } catch (err) {
        console.error("Error toggling torch", err);
      }
    }
  };

  const handleZoomChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseFloat(e.target.value);
    setZoom(value);
    if (html5QrCodeRef.current && isCameraReady) {
      try {
        await html5QrCodeRef.current.applyVideoConstraints({
          // @ts-ignore
          advanced: [{ zoom: value }]
        });
      } catch (err) {
        console.error("Error applying zoom", err);
      }
    }
  };

  const processText = (text: string) => {
    if (isRoutingRef.current || !isMountedRef.current) return;
    const cleanText = text.trim();
    if (!cleanText) return;

    isRoutingRef.current = true;
    setScannedResult(cleanText);

    const stopAndNavigate = async () => {
      if (html5QrCodeRef.current?.isScanning) {
        await html5QrCodeRef.current.stop().catch(() => {});
      }

      let pid = cleanText;
      const product = productsRef.current.find(p => String(p.barcode) === cleanText || String(p.product_id) === cleanText);
      if (product) pid = product.product_id;

      let targetPath = returnTo;
      if (!targetPath || targetPath === '/') {
        targetPath = product ? '/products' : '/add-product';
      }

      const separator = targetPath.includes('?') ? '&' : '?';
      const finalUrl = `${targetPath}${separator}pid=${encodeURIComponent(pid)}`;

      if (isMountedRef.current) {
        navigate(finalUrl, { replace: true });
      }
    };

    stopAndNavigate();
  };

  const handleNativeCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessingFile(true);
    setPhotoErrorMsg(null);

    try {
      // @ts-ignore
      if ('BarcodeDetector' in window) {
        try {
          // @ts-ignore
          const detector = new window.BarcodeDetector({
            formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code']
          });
          const bitmap = await createImageBitmap(file);
          const barcodes = await detector.detect(bitmap);

          if (barcodes.length > 0) {
            processText(barcodes[0].rawValue);
            setIsProcessingFile(false);
            return;
          }
        } catch (detectorErr) {
          console.warn("BarcodeDetector failed, falling back", detectorErr);
        }
      }

      if (!html5QrCodeRef.current) {
        html5QrCodeRef.current = new Html5Qrcode("qr-reader");
      }
      const optimizedFile = await optimizeImageForScanning(file);
      const decodedText = await html5QrCodeRef.current.scanFile(optimizedFile, false);
      processText(decodedText);
    } catch (err) {
      console.warn("Native capture scan notice:", err);
      const msg = "無法從此照片辨識出清晰條碼。請靠近條碼垂直平放拍攝、確保光線充足，或改用「手動輸入」。";
      setPhotoErrorMsg(msg);
      useStore.getState().showToast("❌ " + msg);
    } finally {
      setIsProcessingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const optimizeImageForScanning = (file: File): Promise<File> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.src = URL.createObjectURL(file);
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 1200;
        const MAX_HEIGHT = 1200;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_WIDTH) {
            height *= MAX_WIDTH / width;
            width = MAX_WIDTH;
          }
        } else {
          if (height > MAX_HEIGHT) {
            width *= MAX_HEIGHT / height;
            height = MAX_HEIGHT;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob((blob) => {
            if (blob) {
              resolve(new File([blob], file.name, { type: 'image/jpeg' }));
            } else {
              resolve(file);
            }
          }, 'image/jpeg', 0.9);
        } else {
          resolve(file);
        }
        URL.revokeObjectURL(img.src);
      };
      img.onerror = () => {
        URL.revokeObjectURL(img.src);
        resolve(file);
      };
    });
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    setShowManualModal(false);
    processText(manualCode.trim());
  };

  const handleSelectProduct = (p: typeof products[0]) => {
    setShowManualModal(false);
    processText(p.barcode || p.product_id);
  };

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-slate-950 text-white overflow-hidden relative">
      {/* Hidden file input for native camera capture */}
      <input
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleNativeCapture}
        className="hidden"
        ref={fileInputRef}
      />

      {/* Dual-theme Header */}
      <header className="flex items-center justify-between px-3 py-2.5 md:px-5 md:py-3 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] text-[var(--text-primary)] z-30">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="ds-icon-btn ds-btn-ghost -ml-1"
            title="返回"
            aria-label="返回"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-sm md:text-base font-bold text-[var(--text-primary)] leading-tight">
              條碼掃描
            </h1>
            <p className="text-[11px] text-[var(--text-muted)]">支援 EAN-13, QR Code, Code 128</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isCameraReady && (
            <button
              type="button"
              onClick={toggleTorch}
              className={`ds-icon-btn border ${
                torchOn
                  ? 'bg-amber-500/20 text-amber-500 border-amber-500/40'
                  : 'ds-btn-secondary'
              }`}
              title="開關補光燈"
              aria-label="開關補光燈"
            >
              {torchOn ? <Zap className="w-4 h-4 fill-current" /> : <ZapOff className="w-4 h-4" />}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowManualModal(true)}
            className="ds-btn ds-btn-secondary"
            title="手動輸入條碼"
          >
            <Keyboard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>手動輸入</span>
          </button>
        </div>
      </header>

      {/* Dark Viewfinder Canvas Area (kept dark for optical contrast) */}
      <div className="flex-1 relative bg-slate-950 flex flex-col items-center justify-center overflow-hidden">
        <div id="qr-reader" className="absolute inset-0 w-full h-full z-0"></div>

        {/* Active Viewfinder Framing Overlay */}
        {isCameraReady && !scannedResult && !errorMsg && (
          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center z-10">
            <div className="w-[78vw] max-w-[340px] h-[45vw] max-h-[200px] border-2 border-emerald-400/80 rounded-2xl relative shadow-[0_0_0_100vmax_rgba(2,6,23,0.68)]">
              <div className="absolute -top-1 -left-1 w-6 h-6 border-t-4 border-l-4 border-emerald-400 rounded-tl-xl"></div>
              <div className="absolute -top-1 -right-1 w-6 h-6 border-t-4 border-r-4 border-emerald-400 rounded-tr-xl"></div>
              <div className="absolute -bottom-1 -left-1 w-6 h-6 border-b-4 border-l-4 border-emerald-400 rounded-bl-xl"></div>
              <div className="absolute -bottom-1 -right-1 w-6 h-6 border-b-4 border-r-4 border-emerald-400 rounded-br-xl"></div>
              <div className="absolute left-2 right-2 h-0.5 bg-emerald-400 opacity-85 shadow-[0_0_10px_#34d399] animate-scan-line"></div>
            </div>
            <p className="mt-8 text-white/90 text-xs font-semibold px-4 py-1.5 bg-slate-900/80 rounded-lg border border-white/15 tracking-wider">
              將條碼對準綠色框線
            </p>
          </div>
        )}

        {/* Zoom Controls */}
        {isCameraReady && supportsZoom && (
          <div className="absolute bottom-24 left-0 right-0 px-6 z-20">
            <div className="max-w-xs mx-auto flex items-center gap-3 bg-slate-900/85 backdrop-blur-md px-4 py-2.5 rounded-xl border border-white/15">
              <span className="text-white/70 text-xs font-mono font-bold">1x</span>
              <input
                type="range"
                min="1"
                max={maxZoom}
                step="0.1"
                value={zoom}
                onChange={handleZoomChange}
                className="flex-1 accent-emerald-400 h-1.5 rounded-lg"
              />
              <span className="text-white/70 text-xs font-mono font-bold">{Math.round(maxZoom)}x</span>
            </div>
          </div>
        )}

        {/* Processing Uploaded Image Spinner */}
        {isProcessingFile && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/85 z-[60] backdrop-blur-md">
            <div className="animate-spin rounded-full h-12 w-12 border-4 border-white/10 border-t-emerald-400 mb-4"></div>
            <p className="text-white font-bold text-base">正在分析條碼圖片...</p>
            <p className="text-slate-400 text-xs mt-1">請稍候</p>
          </div>
        )}

        {/* Camera Starting Spinner */}
        {!isCameraReady && !scannedResult && !errorMsg && !isProcessingFile && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950 z-20 p-6 text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-4 border-white/10 border-t-emerald-400 mb-4"></div>
            <p className="text-white font-semibold text-sm">相機啟動中...</p>
            <p className="text-slate-400 text-xs mt-1.5">正在連接視訊鏡頭</p>

            <div className="mt-8 flex flex-col gap-2.5 w-full max-w-xs">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="ds-btn bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold w-full"
              >
                <Camera className="w-4 h-4" />
                改用拍照 / 圖片辨識
              </button>
              <button
                type="button"
                onClick={() => setShowManualModal(true)}
                className="ds-btn bg-white/10 hover:bg-white/15 text-white border border-white/15 w-full"
              >
                <Keyboard className="w-4 h-4 text-emerald-400" />
                直接手動輸入條碼
              </button>
            </div>
          </div>
        )}

        {/* Camera Error / Fallback View */}
        {errorMsg && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/95 z-30 p-6 text-center">
            <div className="w-14 h-14 bg-amber-500/15 border border-amber-500/30 rounded-2xl flex items-center justify-center mb-4 text-amber-400">
              <AlertCircle className="w-7 h-7" />
            </div>
            <h3 className="text-white text-base font-bold mb-1.5">即時鏡頭未啟動</h3>
            <p className="text-slate-300 text-xs max-w-xs leading-relaxed mb-6">
              {errorMsg}
            </p>

            <div className="flex flex-col gap-2.5 w-full max-w-xs">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="ds-btn bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold w-full"
              >
                <Camera className="w-4 h-4" />
                拍照或選擇條碼照片辨識
              </button>

              <button
                type="button"
                onClick={() => setShowManualModal(true)}
                className="ds-btn bg-white/10 hover:bg-white/15 text-white border border-white/15 w-full"
              >
                <Keyboard className="w-4 h-4 text-emerald-400" />
                手動輸入條碼 / 商品編號
              </button>

              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setRetryCount(c => c + 1);
                }}
                className="ds-btn bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 w-full"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重試開啟相機鏡頭
              </button>
            </div>
          </div>
        )}

        {/* Photo decode non-blocking error banner */}
        {photoErrorMsg && (
          <div className="absolute top-4 left-4 right-4 max-w-md mx-auto bg-slate-900/95 border border-rose-500/40 text-rose-100 rounded-xl p-3.5 shadow-xl z-40 flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 text-xs leading-relaxed">
              <div className="font-bold text-rose-200 mb-0.5">照片條碼辨識未成功</div>
              <p className="text-rose-100/80">{photoErrorMsg}</p>
            </div>
            <button
              type="button"
              onClick={() => setPhotoErrorMsg(null)}
              className="ds-icon-btn text-rose-300 hover:text-white"
              aria-label="關閉提示"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Scan Success Toast */}
        {scannedResult && (
          <div className="absolute bottom-24 left-1/2 -translate-x-1/2 bg-emerald-500 text-slate-950 font-bold px-5 py-3 rounded-xl shadow-2xl z-30 flex items-center gap-2 whitespace-nowrap">
            <CheckCircle2 className="w-5 h-5" />
            <span>成功辨識: {scannedResult}</span>
          </div>
        )}

        {/* Bottom Actions Toolbar */}
        {isCameraReady && !errorMsg && (
          <div className="absolute bottom-6 left-0 right-0 flex flex-col items-center gap-3 z-20 px-6 pb-safe">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="ds-btn w-full max-w-xs bg-slate-900/90 hover:bg-slate-800 text-white border border-white/20 backdrop-blur-md shadow-lg"
            >
              <Camera className="w-4 h-4 text-emerald-400" />
              <span>拍照上傳辨識</span>
            </button>
          </div>
        )}
      </div>

      {/* Manual Input Dialog Modal (Dual-theme + Dual-device bottom-sheet/centered) */}
      {showManualModal && (
        <div className="ds-modal-backdrop">
          <div className="ds-modal-panel max-w-md p-4 md:p-5">
            <div className="flex items-center justify-between pb-3 border-b border-[var(--border-hairline)]">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-emerald-500/12 rounded-xl text-emerald-600 dark:text-emerald-400">
                  <Keyboard className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-[var(--text-primary)] text-base">輸入條碼或商品編號</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="ds-icon-btn ds-btn-ghost"
                aria-label="關閉"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="mt-4">
              <div className="relative">
                <input
                  type="text"
                  autoFocus
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="請輸入條碼、商品 ID 或名稱關鍵字..."
                  className="ds-input !pl-10 font-mono"
                />
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <div className="flex gap-2 mt-3">
                <button
                  type="submit"
                  disabled={!manualCode.trim()}
                  className="ds-btn flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                >
                  確認帶入
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="ds-btn ds-btn-secondary"
                >
                  取消
                </button>
              </div>
            </form>

            {/* Quick Product Suggestions */}
            <div className="mt-4 flex-1 overflow-y-auto min-h-0 border-t border-[var(--border-hairline)] pt-3 pb-safe">
              <p className="text-xs text-[var(--text-secondary)] font-semibold mb-2 flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5" />
                <span>現有庫存商品快速選擇 ({filteredProducts.length})：</span>
              </p>
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1 custom-scrollbar">
                {filteredProducts.map(p => (
                  <button
                    key={p.product_id}
                    type="button"
                    onClick={() => handleSelectProduct(p)}
                    className="w-full text-left p-2.5 rounded-xl ds-panel-elevated hover:bg-[var(--bg-surface-hover)] transition-colors flex items-center justify-between group"
                  >
                    <div className="min-w-0 flex-1 mr-2">
                      <p className="text-xs font-bold text-[var(--text-primary)] truncate group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                        {p.name}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] font-mono mt-0.5 truncate">
                        ID: {p.product_id} {p.barcode ? `| 條碼: ${p.barcode}` : ''}
                      </p>
                      <div className="mt-1">
                        <ProductSpecStockBadges product={p} size="xs" />
                      </div>
                    </div>
                    <span className="text-[11px] px-2 py-1 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 rounded-md font-semibold shrink-0">
                      選擇
                    </span>
                  </button>
                ))}
                {filteredProducts.length === 0 && (
                  <p className="text-center py-4 text-xs text-[var(--text-muted)]">
                    查無相符商品，可直接點擊確認帶入自訂編號
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <style>{`
        @keyframes scan-line {
          0% { top: 4% }
          50% { top: 92% }
          100% { top: 4% }
        }
        .animate-scan-line {
          animation: scan-line 2.2s ease-in-out infinite;
        }
        #qr-reader video {
          object-fit: cover !important;
          width: 100% !important;
          height: 100% !important;
          position: absolute;
          top: 0;
          left: 0;
        }
      `}</style>
    </div>
  );
}
