import { Settings as SettingsIcon } from '@/components/iconos';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface InPageSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}

/**
 * H fase 2 — Modal full-screen para configuración in-page. Reemplaza las viejas
 * tabs de Settings (Pipeline/Proyectos/Dashboard/Servicios/EventTypes/Plantillas)
 * permitiendo configurarlas desde la página misma con un botón ⚙️.
 */
export function InPageSettingsDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: InPageSettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!max-w-[min(96vw,1200px)] w-full !h-[92vh] p-0 gap-0 flex flex-col overflow-hidden">
        <DialogHeader className="px-6 py-4 border-b border-border shrink-0 bg-background">
          <DialogTitle className="flex items-center gap-2">
            <SettingsIcon className="size-4 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription className={description ? 'text-2xs text-muted-foreground mt-1' : 'sr-only'}>
            {description || `Configuración de ${title}`}
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface SettingsButtonProps {
  onClick: () => void;
  label?: string;
  /** Si true (default), solo muestra el icono ⚙ sin texto. Si false, muestra "Configurar". */
  iconOnly?: boolean;
}

/** Botón ⚙️ estilizado para usar como trigger del dialog en cada página. */
export function SettingsButton({ onClick, label = 'Configurar', iconOnly = true }: SettingsButtonProps) {
  return (
    <Button variant="outline" size="sm" mode="icon" onClick={onClick} title={label} aria-label={label}>
      <SettingsIcon className="size-4" />
      {!iconOnly && <span className="hidden sm:inline ms-1.5">{label}</span>}
    </Button>
  );
}
