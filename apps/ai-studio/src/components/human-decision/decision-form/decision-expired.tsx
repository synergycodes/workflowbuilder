import styles from './decision-expired.module.css';

import { type DecisionWait, useExecutionStore, waitKey } from '../../../stores/use-execution-store';
import { Hint } from '../hint/hint';

/** A wait the deadline closed, and a decision sent for it that came too late. */
export function DecisionExpired({ wait }: { wait: DecisionWait }) {
  const send = useExecutionStore((state) => state.decisionSends[waitKey(wait)]);

  return (
    <div className={styles['expired']} data-decision-expired>
      <Hint variant="info">The deadline passed before anyone decided.</Hint>
      {send?.status === 'refused' && (
        <p role="alert" className={styles['message']}>
          Your decision was not recorded: {send.message}
        </p>
      )}
    </div>
  );
}
