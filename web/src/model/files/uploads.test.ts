import { expect, test } from 'vitest'
import { splitUploads, typedPath } from './uploads'

test('a path is typed as a shell reads it, its letters in any script left alone', () => {
  expect(typedPath('/tmp/isbell-uploads/0f1e2d3c/截屏 2026 (1).png')).toBe(
    '/tmp/isbell-uploads/0f1e2d3c/截屏\\ 2026\\ \\(1\\).png',
  )
})

test('the images uploaded with a prompt are told from its words and other paths', () => {
  const prompt = [
    'what board is this?',
    'compare with docs/board.md',
    '/var/folders/6b/T/isbell-uploads/acc631d9/IMG_0298.jpeg',
    '/tmp/isbell-uploads/0f1e2d3c/manual.pdf',
    '  /tmp/isbell-uploads/9a8b7c6d/back.PNG',
    '/var/folders/6b/T/isbell-uploads/998b9cea/248.HEIC',
  ].join('\n')
  expect(splitUploads(prompt)).toEqual({
    text: 'what board is this?\ncompare with docs/board.md\n/tmp/isbell-uploads/0f1e2d3c/manual.pdf',
    images: [
      '/var/folders/6b/T/isbell-uploads/acc631d9/IMG_0298.jpeg',
      '/tmp/isbell-uploads/9a8b7c6d/back.PNG',
      '/var/folders/6b/T/isbell-uploads/998b9cea/248.HEIC',
    ],
  })
})

test('on Windows a path is typed as Windows Terminal drops it: its own \\, quoted for a space', () => {
  const dir = 'C:/Users/me/AppData/Local/Temp/isbell-uploads/0f1e2d3c'
  expect(typedPath(`${dir}/a.png`)).toBe(
    'C:\\Users\\me\\AppData\\Local\\Temp\\isbell-uploads\\0f1e2d3c\\a.png',
  )
  expect(typedPath(`${dir}/截屏 1.png`)).toBe(
    '"C:\\Users\\me\\AppData\\Local\\Temp\\isbell-uploads\\0f1e2d3c\\截屏 1.png"',
  )
  expect(splitUploads(`hi\n${dir}/a.png`)).toEqual({ text: 'hi', images: [`${dir}/a.png`] })
})
