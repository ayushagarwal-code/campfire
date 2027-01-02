// Only fixed folder names may become path components. Servers can suggest a
// filename, never a directory. Keep the renderer and the Windows app in sync.
const extensions = {
  Documents: 'pdf txt doc docx odt rtf xls xlsx ods csv ppt pptx odp epub mobi md log json xml yaml yml',
  Images: 'jpg jpeg png webp avif gif bmp svg tif tiff heic heif ico psd raw dng',
  Video: 'mp4 m4v mkv webm avi mov mpg mpeg wmv flv ts 3gp',
  Audio: 'mp3 m4a ogg oga opus wav flac aac aiff wma alac',
  Archives: 'zip zipx rar tar tgz gz 7z bz2 xz zst cab jar iso',
  Programs: 'exe msi msix appx appinstaller apk dmg pkg deb rpm'
}
const lookup = new Map()
for (const [kind, list] of Object.entries(extensions)) {
  for (const ext of list.split(' ')) lookup.set(ext, kind)
}
export const kinds = Object.freeze([...Object.keys(extensions), 'Other'])
export function kindOf(name) {
  const i = typeof name === 'string' ? name.lastIndexOf('.') : -1
  return (i > 0 && lookup.get(name.slice(i + 1).toLowerCase())) || 'Other'
}
