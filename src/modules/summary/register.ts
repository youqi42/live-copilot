import { registerSlot } from '../../dashboard/slots';
import { SummaryCard } from './SummaryCard';

registerSlot({ id: 'summary.operator', view: 'producer', area: 'right', order: 10, component: SummaryCard });
