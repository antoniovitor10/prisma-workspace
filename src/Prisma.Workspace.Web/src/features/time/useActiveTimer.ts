import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { previewMode } from '../../preview';
import { api } from '../../services/api';

export interface ActiveTimer {
  workItemId: string;
  workItemTitle?: string;
  startedAt: string;
}

/** Cronômetro em andamento da pessoa, com a contagem em segundos e a ação de parar. */
export function useActiveTimer() {
  const queryClient = useQueryClient();
  const [elapsed, setElapsed] = useState(0);
  const { data: timer = null } = useQuery<ActiveTimer | null>({
    queryKey: ['active-timer'],
    queryFn: () => api.getMyActiveTimer(),
    retry: false,
    enabled: !previewMode,
    refetchInterval: 20_000,
  });
  const stopTimer = useMutation({
    mutationFn: (workItemId: string) => api.stopTimer(workItemId),
    onSuccess: () => queryClient.setQueryData(['active-timer'], null),
    // As telas com cronômetro próprio (quadro, Meu trabalho) só sabem da parada por este evento.
    onSettled: () => { window.dispatchEvent(new Event('timer-change')); },
  });

  useEffect(() => {
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['active-timer'] });
    window.addEventListener('timer-change', refresh);
    return () => window.removeEventListener('timer-change', refresh);
  }, [queryClient]);

  useEffect(() => {
    if (!timer) { setElapsed(0); return; }
    const tick = () =>
      setElapsed(Math.max(0, Math.floor((Date.now() - new Date(timer.startedAt).getTime()) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [timer]);

  return { timer, elapsed, stopTimer };
}
