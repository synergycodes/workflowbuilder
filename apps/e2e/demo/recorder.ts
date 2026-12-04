import type { Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** `fixed`: seconds a captured frame adds on top of the time it stays on screen outside cuts. */
type Frame = { name: string; at: number; fixed?: number };

/** Seconds a frame stays on screen: its fixed time, plus until the next frame minus any cut that overlaps it. */
export function frameDurations(frames: Frame[], end: number, cuts: [number, number][]): number[] {
  return frames.map((frame, index) => {
    const from = frame.at;
    const to = frames[index + 1]?.at ?? end;
    const cut = cuts.reduce((sum, [start, stop]) => sum + Math.max(0, Math.min(to, stop) - Math.max(from, start)), 0);
    return (frame.fixed ?? 0) + Math.max(0, to - from - cut) / 1000;
  });
}

/**
 * Records the page as lossless frames through the DevTools screencast (Playwright's own video is too soft for UI
 * text), with marked waits cut out, then encodes an MP4 and the GIF with ffmpeg from PATH.
 */
export async function startRecording(page: Page, directory: string) {
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(path.join(directory, 'frames'), { recursive: true });
  const frames: Frame[] = [];
  const cuts: [number, number][] = [];
  let cutFrom: number | undefined;

  const cdp = await page.context().newCDPSession(page);
  cdp.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
    const name = `frames/${String(frames.length).padStart(5, '0')}.png`;
    fs.writeFileSync(path.join(directory, name), Buffer.from(data, 'base64'));
    // Frames arrive in bursts, so the browser's paint time keeps motion even; it is wall-clock seconds, like Date.now().
    frames.push({ name, at: metadata.timestamp ? metadata.timestamp * 1000 : Date.now() });
    // A frame can arrive while the page closes.
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  // The screencast sends a frame only when the page changes; a still page is covered by the frame's duration.
  await cdp.send('Page.startScreencast', { format: 'png' });

  const cutStart = () => {
    cutFrom = Date.now();
  };
  const cutEnd = () => {
    if (cutFrom !== undefined) cuts.push([cutFrom, Date.now()]);
    cutFrom = undefined;
  };
  const capture = async (seconds: number) => {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const name = `frames/${String(frames.length).padStart(5, '0')}.png`;
    fs.writeFileSync(path.join(directory, name), Buffer.from(data, 'base64'));
    frames.push({ name, at: Date.now(), fixed: seconds });
  };

  return {
    /** Starts a stretch the GIF leaves out, such as waiting for the model. */
    cutStart,
    cutEnd,
    /**
     * Adds a frame of the page as it is now, shown for a fixed time whatever capturing it took. Inside a cut, a
     * sequence of these plays an animation at an even pace even when the live screencast would stutter.
     */
    capture,
    /**
     * Captures an animation the page plays on its own for `ms`, each frame held for the time the previous capture took,
     * so it keeps its real pace where the live screencast would drop the frames of a canvas repaint.
     */
    async follow(ms: number) {
      cutStart();
      const start = Date.now();
      let held = 1 / 30;
      while (Date.now() - start < ms) {
        const before = Date.now();
        await capture(held);
        held = (Date.now() - before) / 1000;
      }
      cutEnd();
    },
    async stop() {
      await cdp.send('Page.stopScreencast');
      // A screencast frame arrives after it was painted, so it can land after captures taken later.
      frames.sort((a, b) => a.at - b.at);
      const durations = frameDurations(frames, Date.now(), cuts);
      const kept = frames.flatMap((frame, index) =>
        durations[index]! > 0 ? [`file '${frame.name}'\nduration ${durations[index]!.toFixed(3)}`] : [],
      );
      // The concat demuxer ignores the last duration unless the last file is listed once more.
      const list = [...kept, `file '${frames.at(-1)!.name}'`].join('\n');
      fs.writeFileSync(path.join(directory, 'frames.txt'), list);

      const input = ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', 'frames.txt'];
      const ffmpeg = (arguments_: string[]) =>
        execFileSync('ffmpeg', [...input, ...arguments_], { cwd: directory, stdio: 'inherit' });
      ffmpeg(['-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-crf', '16', 'readme-run.mp4']);
      ffmpeg([
        '-vf',
        'fps=12,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
        'readme-run.gif',
      ]);

      const seconds = durations.reduce((sum, duration) => sum + duration, 0);
      const megabytes = fs.statSync(path.join(directory, 'readme-run.gif')).size / 1024 / 1024;
      return { seconds, megabytes, gif: path.join(directory, 'readme-run.gif') };
    },
  };
}
