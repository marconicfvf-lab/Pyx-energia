import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";

/** Anexo da conta de luz: foto ou PDF, com prévia. O arquivo vai junto na
 * conversa do WhatsApp (o link do WhatsApp não carrega anexo), então a
 * mensagem já avisa que o cliente vai anexar ali. */
export function BillUpload({ onChange }: { onChange?: (file: File | null) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const pick = (f: File | undefined) => {
    setError("");
    if (!f) return;
    const ok = f.type.startsWith("image/") || f.type === "application/pdf";
    if (!ok) { setError("Envie uma foto (JPG/PNG) ou o PDF da conta."); return; }
    if (f.size > 15 * 1024 * 1024) { setError("Arquivo muito grande (máx. 15 MB)."); return; }
    setFile(f);
    setPreview(f.type.startsWith("image/") ? URL.createObjectURL(f) : "");
    onChange?.(f);
  };

  const clear = () => { setFile(null); setPreview(""); onChange?.(null); if (inputRef.current) inputRef.current.value = ""; };

  return (
    <div>
      <input ref={inputRef} type="file" accept="image/*,application/pdf" className="hidden"
        aria-label="Anexar última conta (opcional agora)" onChange={(e) => pick(e.target.files?.[0])} />
      {!file ? (
        <button type="button" onClick={() => inputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary/50 bg-primary/5 px-4 py-4 text-sm font-semibold text-foreground hover:border-primary hover:bg-primary/10">
          <Paperclip className="h-5 w-5 text-primary" />
          Anexar última conta (opcional agora)
        </button>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-primary/40 bg-primary/5 px-3 py-2.5">
          {preview
            ? <img src={preview} alt="Prévia da conta anexada" className="h-12 w-12 rounded-lg object-cover" />
            : <FileText className="h-8 w-8 shrink-0 text-primary" />}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">{file.name}</p>
            <p className="text-xs text-muted-foreground">Conta anexada — envie ela na conversa do WhatsApp que abrir.</p>
          </div>
          <button type="button" aria-label="Remover anexo" onClick={clear} className="p-1 text-muted-foreground hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
      <p className="mt-1.5 text-xs text-muted-foreground">Agora é opcional. Para receber a proposta, enviar a foto/PDF da última conta no WhatsApp é obrigatório.</p>
      {error && <p className="mt-1 text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
