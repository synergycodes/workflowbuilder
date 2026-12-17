import { useStore as useFlowStore } from '@xyflow/react';
import { useEffect } from 'react';

import { useStore } from '../../store/store';

export function CanvasZoomSync() {
  const zoom = useFlowStore((state) => state.transform[2]);
  const setCanvasZoom = useStore((state) => state.setCanvasZoom);

  useEffect(() => {
    setCanvasZoom(zoom);
  }, [zoom, setCanvasZoom]);

  return null;
}
