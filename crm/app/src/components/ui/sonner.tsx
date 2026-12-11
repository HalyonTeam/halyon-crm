'use client';

import * as React from 'react';
import { useTema } from '@/lib/tema';
import { Toaster as Sonner } from 'sonner';

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { oscuro } = useTema();
  // En el celular arriba: abajo están la barra de navegación y el cuadro para escribir.
  const [celular, setCelular] = React.useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches);
  React.useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const cambio = () => setCelular(mq.matches);
    mq.addEventListener('change', cambio);
    return () => mq.removeEventListener('change', cambio);
  }, []);

  return (
    <Sonner
      theme={oscuro ? 'dark' : 'light'}
      position={celular ? 'top-center' : 'bottom-center'}
      className="group toaster [&_[data-type=success]>[data-icon]]:text-success [&_[data-type=success]_[data-title]]:text-success [&_[data-type=info]_[data-title]]:text-info [&_[data-type=error]>[data-icon]]:text-destructive [&_[data-type=error]_[data-title]]:text-destructive"
      toastOptions={{
        classNames: {
          toast:
            'group toast group-[.toaster]:bg-popover group-[.toaster]:text-foreground! group-[.toaster]:border-border group-[.toaster]:shadow-flotante group-[.toaster]:rounded-xl! group-[.toaster]:font-sans has-[[role=alert]]:border-0! has-[[role=alert]]:shadow-none! has-[[role=alert]]:bg-transparent!',
          description: 'group-[.toast]:text-muted-foreground',
          actionButton:
            'group-[.toast]:rounded-full! group-[.toast]:bg-primary group-[.toast]:text-primary-foreground!',
          cancelButton:
            'group-[.toast]:rounded-full! group-[.toast]:bg-secondary group-[.toast]:text-secondary-foreground!',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
