#!/usr/bin/env bash
# From style-proof output, one column per scene, with the cover first.
# https://imagemagick.org/script/command-line-options.php#append
set -eu
cd "$(dirname "$0")/../docs/styles"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for dir in */; do
  (
    cd "$dir"
    columns=()
    for scene in cover scenes/en-9x16/*.png; do
      file=$(basename "$scene")
      column="$work/$file"
      columns+=("$column")
      for tag in en-9x16 hi-9x16 en-16x9 hi-16x9; do
        source="scenes/$tag/$file"
        if [[ $scene == cover ]]; then source="cover-$tag.png"; fi
        width=318
        if [[ $tag == *9x16 ]]; then width=156; fi
        magick "$source" -resize "${width}x" -bordercolor '#26272a' -border 3 "$work/$tag.png"
      done
      magick "$work/en-9x16.png" "$work/hi-9x16.png" +append "$work/pair.png"
      magick "$work/pair.png" "$work/en-16x9.png" "$work/hi-16x9.png" -append "png:$column"
    done
    magick "${columns[@]}" +append -strip -quality 88 -define jpeg:extent=380KB sheet.jpg
    wc -c sheet.jpg
    echo "$dir"
  )
done
