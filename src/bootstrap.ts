import { initAccess } from './hostedAccess';
// Load game modules after the session check. Game defaults are set once per page.
void initAccess().then(() => import('./main'));
