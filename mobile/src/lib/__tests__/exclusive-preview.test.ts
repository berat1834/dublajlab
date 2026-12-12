import { describe, expect, it, jest } from '@jest/globals';

import { releaseExclusivePreview, toggleExclusivePreview, type PreviewPlayer } from '../exclusive-preview';

function fakePlayer() {
  const player = {
    playing: false,
    play: jest.fn(() => { player.playing = true; }),
    pause: jest.fn(() => { player.playing = false; }),
    seekTo: jest.fn((_seconds: number) => Promise.resolve()),
  };
  return player satisfies PreviewPlayer;
}

describe('toggleExclusivePreview', () => {
  it('stops the previous preview when another one starts', () => {
    const robot = fakePlayer();
    const dramatic = fakePlayer();
    toggleExclusivePreview(robot);
    toggleExclusivePreview(dramatic);
    expect(robot.pause).toHaveBeenCalledTimes(1);
    expect(robot.playing).toBe(false);
    expect(dramatic.playing).toBe(true);
    expect(dramatic.seekTo).toHaveBeenCalledWith(0);
    releaseExclusivePreview(dramatic);
  });

  it('stops a preview when it is tapped again while playing', () => {
    const robot = fakePlayer();
    toggleExclusivePreview(robot);
    toggleExclusivePreview(robot);
    expect(robot.playing).toBe(false);
    toggleExclusivePreview(robot);
    expect(robot.playing).toBe(true);
    releaseExclusivePreview(robot);
  });

  it('does not touch a released player', () => {
    const closed = fakePlayer();
    const next = fakePlayer();
    toggleExclusivePreview(closed);
    releaseExclusivePreview(closed);
    toggleExclusivePreview(next);
    expect(closed.pause).not.toHaveBeenCalled();
    releaseExclusivePreview(next);
  });

  it('survives pausing a player that was already freed', () => {
    const freed = fakePlayer();
    freed.pause.mockImplementation(() => { throw new Error('released'); });
    const next = fakePlayer();
    toggleExclusivePreview(freed);
    expect(() => toggleExclusivePreview(next)).not.toThrow();
    expect(next.playing).toBe(true);
    releaseExclusivePreview(next);
  });
});
