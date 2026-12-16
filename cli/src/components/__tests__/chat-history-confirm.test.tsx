/**
 * /history used to bind a row's [×] straight to deleteChatSession, i.e. an
 * `rm -rf` of the chat directory on one click, with no confirm and no undo.
 * These tests mount the real screen against a temporary data directory and
 * assert the confirm gate: one activation deletes nothing, the second deletes,
 * and Esc / moving off the row disarm it.
 */
import fs from 'fs'
import os from 'os'
import path from 'path'

import { createTestRenderer } from '@opentui/core/testing'
import { createRoot, flushSync } from '@opentui/react'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import React from 'react'

import { initializeThemeStore } from '../../hooks/use-theme'
import { setProjectRoot } from '../../project-files'
import { ChatHistoryScreen } from '../chat-history-screen'

let cleanupRenderer: (() => void) | undefined
let tempRoot = ''
let previousConfigDir: string | undefined
let chatsDir = ''

function writeChat(chatId: string, prompt: string) {
  const chatDir = path.join(chatsDir, chatId)
  fs.mkdirSync(chatDir, { recursive: true })
  fs.writeFileSync(
    path.join(chatDir, 'chat-messages.json'),
    JSON.stringify([
      {
        id: `${chatId}-message`,
        variant: 'user',
        content: prompt,
        timestamp: new Date().toISOString(),
        blocks: [],
      },
    ]),
  )
}

const chatExists = (chatId: string) =>
  fs.existsSync(path.join(chatsDir, chatId))

beforeAll(() => {
  initializeThemeStore()
})

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codebuff-history-confirm-'))
  previousConfigDir = process.env.FREEBUFF_CONFIG_DIR
  process.env.FREEBUFF_CONFIG_DIR = path.join(tempRoot, 'config')
  const projectDir = path.join(tempRoot, 'project')
  fs.mkdirSync(projectDir, { recursive: true })
  setProjectRoot(projectDir)
  chatsDir = path.join(
    process.env.FREEBUFF_CONFIG_DIR,
    'projects',
    'project',
    'chats',
  )

  writeChat('chat-older', 'older prompt')
  writeChat('chat-newer', 'newest prompt')
  // Pin mtimes so the list order (newest first) does not depend on write speed.
  fs.utimesSync(
    path.join(chatsDir, 'chat-older'),
    new Date(1_000_000),
    new Date(1_000_000),
  )
  fs.utimesSync(
    path.join(chatsDir, 'chat-newer'),
    new Date(2_000_000),
    new Date(2_000_000),
  )
})

afterEach(() => {
  cleanupRenderer?.()
  cleanupRenderer = undefined
  if (previousConfigDir === undefined) {
    delete process.env.FREEBUFF_CONFIG_DIR
  } else {
    process.env.FREEBUFF_CONFIG_DIR = previousConfigDir
  }
  fs.rmSync(tempRoot, { recursive: true, force: true })
})

const mountScreen = async () => {
  const opened: string[] = []
  const state = { cancels: 0, newChats: 0 }

  const Harness = () => (
    <ChatHistoryScreen
      onSelectChat={(chatId) => opened.push(chatId)}
      onCancel={() => {
        state.cancels++
      }}
      onNewChat={() => {
        state.newChats++
      }}
    />
  )

  const setup = await createTestRenderer({
    width: 90,
    height: 20,
    kittyKeyboard: true,
  })
  const root = createRoot(setup.renderer)
  cleanupRenderer = () => {
    flushSync(() => root.unmount())
    setup.renderer.destroy()
  }

  flushSync(() => root.render(<Harness />))
  await setup.renderOnce()

  const dispatch = async (act: () => void) => {
    flushSync(act)
    await setup.renderOnce()
  }

  /** Click a cell located by an exact string in the rendered frame. */
  const clickText = async (text: string) => {
    const lines = setup.captureCharFrame().split('\n')
    const y = lines.findIndex((line) => line.includes(text))
    if (y === -1) throw new Error(`"${text}" is not on screen`)
    const x = lines[y]!.indexOf(text) + 1
    await setup.mockMouse.click(x, y)
    await setup.renderOnce()
  }

  return Object.assign(setup, {
    opened,
    state,
    press: dispatch,
    clickText,
  })
}

describe('ChatHistoryScreen delete confirmation', () => {
  test('Delete arms the focused row and removes nothing', async () => {
    const screen = await mountScreen()

    await screen.press(() => screen.mockInput.pressKey('DELETE'))

    expect(screen.captureCharFrame()).toContain('Delete? newest prompt')
    expect(screen.captureCharFrame()).toContain(
      'Delete this chat? Enter or [×] again to confirm',
    )
    expect(chatExists('chat-newer')).toBe(true)
    expect(screen.opened).toEqual([])
  })

  test('Enter on the armed row deletes it', async () => {
    const screen = await mountScreen()

    await screen.press(() => screen.mockInput.pressKey('DELETE'))
    await screen.press(() => screen.mockInput.pressEnter())

    expect(chatExists('chat-newer')).toBe(false)
    expect(chatExists('chat-older')).toBe(true)
    expect(screen.captureCharFrame()).toContain('Chat deleted')
    expect(screen.captureCharFrame()).not.toContain('newest prompt')
  })

  test('Esc disarms the row and the chat survives', async () => {
    const screen = await mountScreen()

    await screen.press(() => screen.mockInput.pressKey('DELETE'))
    await screen.press(() => screen.mockInput.pressEscape())

    expect(chatExists('chat-newer')).toBe(true)
    expect(screen.state.cancels).toBe(0)
    expect(screen.captureCharFrame()).not.toContain('Delete? newest prompt')

    // The abandoned arm does not linger: Enter opens the chat again.
    await screen.press(() => screen.mockInput.pressEnter())
    expect(screen.opened).toEqual(['chat-newer'])
  })

  test('clicking [×] twice deletes, once removes nothing', async () => {
    const screen = await mountScreen()

    await screen.clickText('[×]')
    expect(chatExists('chat-newer')).toBe(true)
    expect(screen.captureCharFrame()).toContain('Delete? newest prompt')

    await screen.clickText('[×]')
    expect(chatExists('chat-newer')).toBe(false)
    expect(chatExists('chat-older')).toBe(true)
  })

  test('moving the cursor off the armed row disarms it', async () => {
    const screen = await mountScreen()

    await screen.press(() => screen.mockInput.pressKey('DELETE'))
    await screen.press(() => screen.mockInput.pressArrow('down'))

    expect(screen.captureCharFrame()).not.toContain('Delete? newest prompt')

    // Enter now opens the row the cursor moved to instead of deleting.
    await screen.press(() => screen.mockInput.pressEnter())

    expect(screen.opened).toEqual(['chat-older'])
    expect(chatExists('chat-newer')).toBe(true)
    expect(chatExists('chat-older')).toBe(true)
  })
})
