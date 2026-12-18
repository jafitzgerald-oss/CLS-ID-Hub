# Pin bundled course upload folder in GNOME Files

Whenever you finish running `course-bundler` (`bundle_course.py`) or updating a staged course bundle in `for_upload_to_storage/<COURSE-CODE>/` on this Cloudtop, automatically pin the parent `for_upload_to_storage` directory in GNOME Files so the user does not have to navigate through nested folders when clicking **Upload folder** in Google Cloud Storage.

## How to pin the folder
1. Read `/usr/local/google/home/jafitzgerald/.config/gtk-3.0/bookmarks` using `read_file` (use `read_file` and `edit_file` directly rather than a sandboxed shell command, because the terminal sandbox hides `~/.config/gtk-3.0`).
2. Percent-encode any spaces or special characters in the absolute path to `course_content/<COURSE-CODE>/for_upload_to_storage` (for example, `Partner enablement github` becomes `Partner%20enablement%20github`) to build a valid `file://` URI.
3. Keep all existing non-bundle bookmarks (such as `Documents`, `Music`, `Pictures`, `Videos`, `Downloads`, or any custom bookmarks) untouched.
4. Remove any previous course bundle bookmark line whose label starts with `Upload: ` so the GNOME Files sidebar stays tidy with only the latest bundled course.
5. Append the new bookmark line in this exact format:
   ```text
   file://<percent-encoded-path-to>/for_upload_to_storage Upload: <COURSE-CODE>
   ```
6. Confirm in your reply that GNOME Files now has `Upload: <COURSE-CODE>` pinned to the staged `for_upload_to_storage` folder (containing the `<COURSE-CODE>` folder ready to select in GCS **Upload folder**).
