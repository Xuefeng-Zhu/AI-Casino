import { Trophy } from 'lucide-react';
import { hedraModels } from './hedraRoster';
import './hallLink.css';

export function HallLink({ zh, model, short }: { zh: boolean; model?: string; short?: string }) {
  const id = model || (short && hedraModels.find(m=>m.short===short)?.id);
  const title = zh ? '名人堂' : 'Hall of Fame';
  return (
    <a className="hall-link" href={id ? '#hall/' + encodeURIComponent(id) : '#hall'} aria-label={title} title={title}>
      <Trophy size={17} aria-hidden="true" />
      <span>{title}</span>
    </a>
  );
}
