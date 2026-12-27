Walkman music player sekarang memutar audio langsung melalui YouTube IFrame Player API resmi (tidak ada file MP3 berhak cipta yang disimpan di repository ini).

Untuk mengganti daftar lagu, ubah `youtubeId` dan `youtubeUrl` pada `WALKMAN_TRACKS` di:
  src/scripts/walkmanPlayer.ts

Track saat ini:
  01. Color Your Night — Lotus Juice - Topic (https://www.youtube.com/watch?v=j9Sn1nFGQQ8)
  02. A Sky Full of Stars (P4R Revival) — RobJoker (https://www.youtube.com/watch?v=2_1fA63-Wkc)
  03. Heartbeat, Heartbreak — Shihoko Hirata - Topic (https://www.youtube.com/watch?v=lKcy4hLvzgI)

Jika koneksi offline atau embed YouTube diblokir browser/jaringan, player otomatis beralih ke demo synth original (Web Audio API).
