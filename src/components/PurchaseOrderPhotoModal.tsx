import React, { useState, useEffect, useRef } from 'react';
import { PurchaseOrder } from '../lib/db';
import { 
  X, Camera, Upload, Trash2, ExternalLink, Image as ImageIcon, 
  Check, Loader2, Plus, AlertCircle, Eye, RefreshCw, ZoomIn
} from 'lucide-react';
import { optimizeImageForUpload } from '../lib/localOcrEngine';

interface PurchaseOrderPhotoModalProps {
  po: PurchaseOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onSaveImages: (poId: string, newImageUrls: string) => Promise<void>;
  uploadInvoiceImage: (base64Data: string, fileName?: string) => Promise<{ success: boolean; url?: string; viewUrl?: string; fileId?: string; error?: string }>;
  vendorName?: string;
  isCloudConfigured?: boolean;
  showToast: (msg: string) => void;
}

export default function PurchaseOrderPhotoModal({
  po,
  isOpen,
  onClose,
  onSaveImages,
  uploadInvoiceImage,
  vendorName,
  isCloudConfigured = true,
  showToast
}: PurchaseOrderPhotoModalProps) {
  const [existingUrls, setExistingUrls] = useState<string[]>([]);
  const [newImageFiles, setNewImageFiles] = useState<File[]>([]);
  const [newImagePreviews, setNewImagePreviews] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string>('');
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (po && isOpen) {
      const urls = po.invoice_image_url 
        ? po.invoice_image_url.split('\n').map(u => u.trim()).filter(Boolean)
        : [];
      setExistingUrls(urls);
      setNewImageFiles([]);
      setNewImagePreviews([]);
      setIsUploading(false);
      setUploadProgress('');
      setZoomImageUrl(null);
      setConfirmClearAll(false);
      setIsDragOver(false);
      setBrokenUrls({});
    }
  }, [isOpen, po?.po_id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomImageUrl) {
          setZoomImageUrl(null);
        } else if (!isUploading) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, zoomImageUrl, isUploading, onClose]);

  if (!isOpen || !po) return null;

  const isSupportedImageFile = (f: File) =>
    f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name || '');

  const handleSelectFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    const validImageFiles = fileArray.filter(isSupportedImageFile);
    
    if (validImageFiles.length === 0) {
      showToast('❌ 請選擇圖檔格式 (JPG, PNG, WEBP)');
      return;
    }

    const readers = validImageFiles.map(file => {
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
          const result = e.target?.result;
          if (typeof result === 'string' && result) {
            resolve(result);
          } else {
            reject(new Error(`無法讀取檔案 ${file.name}`));
          }
        };
        reader.onerror = () => reject(new Error(`讀取檔案失敗：${file.name}`));
        reader.onabort = () => reject(new Error(`讀取檔案已中斷：${file.name}`));
        reader.readAsDataURL(file);
      });
    });

    try {
      const newUrls = await Promise.all(readers);
      setNewImageFiles(prev => [...prev, ...validImageFiles]);
      setNewImagePreviews(prev => [...prev, ...newUrls]);
      setConfirmClearAll(false);
      showToast(`📸 已加入 ${validImageFiles.length} 張照片，點擊下方「儲存並更新照片」即可完成存檔`);
    } catch (err) {
      console.error('Failed to read image files', err);
      showToast('❌ 讀取圖片失敗，請改選 JPG 或 PNG 格式圖檔');
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile();
        if (file) pastedFiles.push(file);
      }
    }
    if (pastedFiles.length > 0) {
      handleSelectFiles(pastedFiles);
      showToast(`📋 已貼上剪貼簿照片 (${pastedFiles.length} 張)`);
    }
  };

  const handleRemoveExisting = (indexToRemove: number) => {
    setExistingUrls(prev => prev.filter((_, idx) => idx !== indexToRemove));
    setConfirmClearAll(false);
  };

  const handleRemoveNew = (indexToRemove: number) => {
    setNewImageFiles(prev => prev.filter((_, idx) => idx !== indexToRemove));
    setNewImagePreviews(prev => prev.filter((_, idx) => idx !== indexToRemove));
    setConfirmClearAll(false);
  };

  const handleSave = async (forceClearEmpty: boolean = false) => {
    if (existingUrls.length === 0 && newImagePreviews.length === 0 && !forceClearEmpty) {
      setConfirmClearAll(true);
      return;
    }
    setConfirmClearAll(false);

    try {
      setIsUploading(true);
      const finalUrls = [...existingUrls];
      const failedIndices = new Set<number>();
      let firstError = '';
      let uploadedCount = 0;

      if (newImagePreviews.length > 0) {
        for (let i = 0; i < newImagePreviews.length; i++) {
          setUploadProgress(`正在壓縮並上傳新照片 (${i + 1}/${newImagePreviews.length})...`);
          const preview = newImagePreviews[i];
          const optimized = await optimizeImageForUpload(preview);
          const fileName = `PO_${po.po_id}_Doc_${Date.now()}_${i + 1}.jpg`;

          const uploadRes = await uploadInvoiceImage(optimized, fileName);
          if (uploadRes.success && uploadRes.url && !uploadRes.url.startsWith('data:image')) {
            finalUrls.push(uploadRes.url);
            uploadedCount++;
          } else {
            failedIndices.add(i);
            if (!firstError) {
              firstError = uploadRes.error || '無法上傳至 Google Drive（為保護試算表不超過 50,000 字元上限，已擋下直接寫入）';
            }
          }
        }
      }

      const origUrls = po.invoice_image_url
        ? po.invoice_image_url.split('\n').map(u => u.trim()).filter(Boolean)
        : [];
      const existingChanged =
        existingUrls.length !== origUrls.length ||
        existingUrls.some((u, idx) => u !== origUrls[idx]);

      if (failedIndices.size > 0) {
        if (uploadedCount > 0 || existingChanged) {
          setUploadProgress('正在儲存已成功上傳的照片...');
          await onSaveImages(po.po_id, finalUrls.join('\n'));
          setExistingUrls(finalUrls);
        }
        setNewImageFiles(prev => prev.filter((_, idx) => failedIndices.has(idx)));
        setNewImagePreviews(prev => prev.filter((_, idx) => failedIndices.has(idx)));
        showToast(
          uploadedCount > 0
            ? `⚠️ 已存檔 ${uploadedCount} 張照片，但有 ${failedIndices.size} 張上傳 Google Drive 失敗：${firstError}`
            : `❌ 單據照片上傳 Google Drive 失敗：${firstError}（未變更試算表資料，請重試）`
        );
        return;
      }

      const mergedUrlString = finalUrls.join('\n');
      setUploadProgress('正在儲存採購單紀錄...');
      await onSaveImages(po.po_id, mergedUrlString);
      showToast(`✅ 採購單【${po.po_id}】單據照片已成功更新存檔！(共 ${finalUrls.length} 張)`);
      onClose();
    } catch (err: any) {
      console.error('Failed to save purchase order photos', err);
      showToast(`❌ 儲存單據照片失敗: ${err.message || '未知錯誤'}`);
    } finally {
      setIsUploading(false);
      setUploadProgress('');
    }
  };

  const totalPhotosCount = existingUrls.length + newImagePreviews.length;

  return (
    <div
      className="ds-modal-backdrop z-[120]"
      onPaste={handlePaste}
      onClick={() => {
        if (!isUploading && !zoomImageUrl) onClose();
      }}
    >
      <div
        className={`ds-modal-panel max-w-2xl transition-colors ${isDragOver ? 'ring-2 ring-sky-500' : ''}`}
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isUploading) setIsDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDragOver(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          if (!isUploading && e.dataTransfer?.files?.length) {
            handleSelectFiles(e.dataTransfer.files);
          }
        }}
      >
        {/* Header */}
        <div className="px-4 py-3.5 md:px-5 md:py-4 bg-[var(--bg-surface-elevated)] border-b border-[var(--border-hairline)] flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Camera className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <h3 className="text-base md:text-sm font-bold text-[var(--text-primary)]">
                採購單據照片存檔 / 補傳管理
              </h3>
              <span className={`text-[11px] font-semibold ${
                po.status === 'completed'
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : po.status === 'partial'
                  ? 'text-indigo-700 dark:text-indigo-300'
                  : 'text-amber-700 dark:text-amber-300'
              }`}>
                · {po.status === 'completed' ? '已結案' : po.status === 'partial' ? '部分到貨' : '待到貨'}
              </span>
            </div>
            <div className="text-xs text-[var(--text-muted)] flex items-center gap-2 flex-wrap">
              <span>單號 <strong className="text-[var(--text-primary)] font-mono">{po.po_id}</strong></span>
              <span aria-hidden="true">·</span>
              <span>廠商 <strong className="text-[var(--text-primary)]">{vendorName || po.vendor_name || po.vendor_id || '未指定'}</strong></span>
              {po.expected_date && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>預計到貨 {po.expected_date}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">共 {totalPhotosCount} 張</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            className="ds-icon-btn text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-4 custom-scrollbar">
          {!isCloudConfigured && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-0.5">
                <p className="font-bold">尚未設定 Google Apps Script 雲端連線</p>
                <p className="text-[11px] opacity-90">新增單據照片需透過 Apps Script 上傳至 Google Drive 歸檔；請先至「系統設定 / 後端代碼與文件」完成連線設定，再點擊儲存上傳。</p>
              </div>
            </div>
          )}

          {/* Action buttons to add photos */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 ds-panel-elevated rounded-xl">
            <div className="text-xs text-[var(--text-secondary)] font-medium">
              支援已結案單據補拍、拖曳檔案、多張追加或剪貼簿貼上 (Ctrl+V)
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                disabled={isUploading}
                className="ds-btn ds-btn-primary flex-1 sm:flex-none"
              >
                <Camera className="w-4 h-4 md:w-3.5 md:h-3.5" />
                <span>拍照</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="ds-btn ds-btn-secondary flex-1 sm:flex-none"
              >
                <Upload className="w-4 h-4 md:w-3.5 md:h-3.5 text-sky-600 dark:text-sky-400" />
                <span>選取照片</span>
              </button>
            </div>

            <input
              type="file"
              ref={cameraInputRef}
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleSelectFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <input
              type="file"
              ref={fileInputRef}
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleSelectFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </div>

          {/* Existing Photos Section */}
          {existingUrls.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
                <span className="flex items-center gap-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  已存檔單據照片 ({existingUrls.length} 張)
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">點擊圖片可放大檢視</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {existingUrls.map((url, idx) => (
                  <div
                    key={idx}
                    className="relative bg-slate-900 border border-[var(--border-hairline)] rounded-xl overflow-hidden aspect-[4/3] flex flex-col justify-between"
                  >
                    {brokenUrls[url] ? (
                      <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center gap-1.5 bg-slate-900 text-slate-300">
                        <AlertCircle className="w-5 h-5 text-amber-400" />
                        <span className="text-[11px] leading-tight">無法載入縮圖預覽</span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <button
                            type="button"
                            onClick={() => setBrokenUrls(prev => {
                              const next = { ...prev };
                              delete next[url];
                              return next;
                            })}
                            className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>重試</span>
                          </button>
                          {url.startsWith('http') && (
                            <a
                              href={url}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 text-[10px] font-semibold flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>開啟</span>
                            </a>
                          )}
                        </div>
                      </div>
                    ) : (
                      <img
                        src={url}
                        alt={`Saved Invoice ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover cursor-pointer hover:scale-105 transition-transform duration-200"
                        onClick={() => setZoomImageUrl(url)}
                        onError={() => setBrokenUrls(prev => ({ ...prev, [url]: true }))}
                      />
                    )}

                    <div className="absolute top-1.5 left-1.5 px-2 py-0.5 bg-black/75 backdrop-blur-sm rounded-md text-[11px] font-mono text-white font-semibold">
                      #{idx + 1}
                    </div>

                    <div className="absolute top-1.5 right-1.5 flex items-center gap-1 z-10">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setZoomImageUrl(url);
                        }}
                        className="min-h-[34px] min-w-[34px] md:min-h-[28px] md:min-w-[28px] p-1 bg-black/80 hover:bg-sky-600 text-white rounded-lg flex items-center justify-center border border-white/20 transition-colors cursor-pointer"
                        title="放大檢視"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      {url.startsWith('http') && (
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="min-h-[34px] min-w-[34px] md:min-h-[28px] md:min-w-[28px] p-1 bg-black/80 hover:bg-sky-600 text-white rounded-lg flex items-center justify-center border border-white/20 transition-colors cursor-pointer"
                          title="在 Google Drive 開啟"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveExisting(idx);
                        }}
                        className="min-h-[34px] min-w-[34px] md:min-h-[28px] md:min-w-[28px] p-1 bg-black/80 hover:bg-rose-600 text-white rounded-lg flex items-center justify-center border border-rose-400/40 transition-colors cursor-pointer"
                        title="刪除此張照片"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* New / Pending Upload Photos Section */}
          {newImagePreviews.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
              <div className="flex items-center justify-between text-xs font-semibold text-sky-700 dark:text-sky-300">
                <span className="flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5" />
                  本次新增待上傳照片 ({newImagePreviews.length} 張)
                </span>
                <span className="text-[11px] text-amber-600 dark:text-amber-300">尚未儲存，請點擊下方儲存鈕</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {newImagePreviews.map((preview, idx) => (
                  <div
                    key={idx}
                    className="relative bg-slate-900 border border-sky-500/40 rounded-xl overflow-hidden aspect-[4/3]"
                  >
                    <img
                      src={preview}
                      alt={`New Upload Preview ${idx + 1}`}
                      className="w-full h-full object-cover cursor-pointer"
                      onClick={() => setZoomImageUrl(preview)}
                    />

                    <div className="absolute top-1.5 left-1.5 px-2 py-0.5 bg-sky-600/90 rounded-md text-[11px] font-mono text-white font-semibold">
                      新增 +{idx + 1}
                    </div>

                    <div className="absolute top-1.5 right-1.5 flex items-center gap-1 z-10">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setZoomImageUrl(preview);
                        }}
                        className="min-h-[34px] min-w-[34px] md:min-h-[28px] md:min-w-[28px] p-1 bg-black/80 hover:bg-sky-600 text-white rounded-lg flex items-center justify-center border border-white/20 transition-colors cursor-pointer"
                        title="放大檢視"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveNew(idx);
                        }}
                        className="min-h-[34px] min-w-[34px] md:min-h-[28px] md:min-w-[28px] p-1 bg-black/80 hover:bg-rose-600 text-white rounded-lg flex items-center justify-center border border-rose-400/40 transition-colors cursor-pointer"
                        title="刪除此張照片"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Empty State */}
          {totalPhotosCount === 0 && (
            <div className="py-10 px-4 text-center space-y-3 ds-panel-elevated border-dashed rounded-xl">
              <div className="w-12 h-12 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center mx-auto text-[var(--text-muted)]">
                <Camera className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm md:text-xs font-semibold text-[var(--text-primary)]">
                  尚未上傳任何進貨單據、發票或送貨單照片
                </p>
                <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                  已結案之採購單亦可隨時拍照或補傳單據，上傳後將同步留存至雲端。
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="ds-btn ds-btn-primary"
                >
                  <Camera className="w-4 h-4 md:w-3.5 md:h-3.5" />
                  <span>立即拍照</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="ds-btn ds-btn-secondary"
                >
                  <Upload className="w-4 h-4 md:w-3.5 md:h-3.5" />
                  <span>選取檔案</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Inline Confirm Empty Clear */}
        {confirmClearAll && (
          <div className="px-4 py-3 md:px-5 bg-rose-500/10 border-t border-rose-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>目前沒有任何單據照片，確定要清空此採購單的照片存檔嗎？</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="ds-btn ds-btn-secondary min-h-[36px] md:min-h-[30px] md:h-[30px] px-3 text-xs"
              >
                保留再看看
              </button>
              <button
                type="button"
                onClick={() => handleSave(true)}
                className="ds-btn bg-rose-600 hover:bg-rose-500 text-white min-h-[36px] md:min-h-[30px] md:h-[30px] px-3 text-xs font-bold"
              >
                確認清空存檔
              </button>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-4 py-3 md:px-5 md:py-3.5 bg-[var(--bg-surface-elevated)] border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-safe">
          <div className="text-xs text-[var(--text-muted)]">
            {uploadProgress ? (
              <span className="text-sky-600 dark:text-sky-300 font-semibold flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {uploadProgress}
              </span>
            ) : (
              <span className="font-mono tabular-nums">共保留 {totalPhotosCount} 張單據照片存檔</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isUploading}
              className="ds-btn ds-btn-secondary flex-1 sm:flex-none"
            >
              取消
            </button>

            <button
              type="button"
              onClick={() => handleSave(false)}
              disabled={isUploading}
              className="ds-btn bg-emerald-600 hover:bg-emerald-500 text-white flex-1 sm:flex-none"
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>儲存上傳中...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>儲存並更新照片</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Full Image Zoom Modal */}
      {zoomImageUrl && (
        <div
          className="fixed inset-0 bg-black/95 z-[130] flex items-center justify-center p-4"
          onClick={() => setZoomImageUrl(null)}
        >
          <div className="relative max-w-5xl max-h-[95vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between p-2 text-white">
              <span className="text-xs text-slate-300 font-semibold">單據放大檢視</span>
              <button
                type="button"
                onClick={() => setZoomImageUrl(null)}
                className="ds-icon-btn bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {brokenUrls[zoomImageUrl] ? (
              <div className="p-8 rounded-xl border border-white/20 bg-slate-900 text-center space-y-3 text-slate-200 max-w-md">
                <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
                <p className="text-sm font-semibold">無法直接載入雲端硬碟預覽圖</p>
                <p className="text-xs text-slate-400">請確認該 Google Drive 檔案權限已設為「知道連結的使用者皆可檢視」，或點擊下方按鈕直接開啟原檔。</p>
                {zoomImageUrl.startsWith('http') && (
                  <a
                    href={zoomImageUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="ds-btn ds-btn-primary inline-flex"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>在 Google Drive 開啟</span>
                  </a>
                )}
              </div>
            ) : (
              <img
                src={zoomImageUrl}
                alt="Zoomed document"
                referrerPolicy="no-referrer"
                className="max-h-[85vh] w-auto object-contain rounded-xl border border-white/20"
                onError={() => setBrokenUrls(prev => ({ ...prev, [zoomImageUrl]: true }))}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
