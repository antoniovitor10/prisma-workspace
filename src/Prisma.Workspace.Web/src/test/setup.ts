import '@testing-library/jest-dom/vitest';
import { beforeEach, vi } from 'vitest';

// Padrão dos testes de tela: quem pode tudo. O teste de permissão troca a resposta.
beforeEach(async () => {
  const { api } = await import('../services/api');
  const { fullProjectAccess } = await import('../features/access/useAccess');
  if (typeof api.getProjectAccess === 'function') vi.spyOn(api, 'getProjectAccess').mockResolvedValue(fullProjectAccess);
  if (typeof api.getOrganizationAccess === 'function') vi.spyOn(api, 'getOrganizationAccess').mockResolvedValue({
    role: 1, allowedPermissions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], canCreateTasks: true, canEditTasks: true, canViewReports: true,
  });
});
