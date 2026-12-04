# IoT Smart Monitor

Dashboard monitoring & kontrol untuk Tubes — Telkom University.

**Live:** https://iot-smart-monitor-omega.vercel.app

## Status saat ini: MODE SIMULASI

Tampilan sudah fungsional penuh, tapi **belum terhubung ke alat**:

- Nilai suhu & kelembapan dibangkitkan simulator di browser (random walk + siklus ~100 detik)
- Kontrol lampu/kipas, threshold, dan mode AUTO/MANUAL **sudah berfungsi** dan tersimpan di `localStorage`
- Grafik riwayat 2 menit digambar di canvas (tanpa library)

## Target arsitektur

```
LM35 + DHT22 ──► ESP32 ──MQTTS 8883──► MQTT broker ◄──WSS 8084── Browser (Vercel)
                    ▲                        │
                    └────── cmd topic ◄──────┘
```

Topik yang direncanakan:

| Topik | Arah | Payload |
|---|---|---|
| `tubes/mogi/telemetry` | ESP32 → broker (retained) | `{"t":28.4,"h":65.2,"lamp":false,"fan":false}` |
| `tubes/mogi/cmd` | Web → broker | `{"lamp":true}` |
| `tubes/mogi/threshold` | Web → broker | `{"tmax":30,"hmax":70}` |
| `tubes/mogi/status` | ESP32 LWT | `online` / `offline` |

Catatan hardware:

- LM35 **wajib** di pin ADC1 (GPIO32–39 di ESP32 klasik, GPIO0–4 di ESP32-C3) — ADC2 mati saat WiFi aktif
- DHT22 butuh pull-up 10kΩ dan jeda baca ≥ 2 detik
- Relay module umumnya active-LOW, coil 5V, jangan diberi 5V ke GPIO

## Deploy

Auto-deploy aktif: setiap `git push` ke branch `master` memicu build produksi di Vercel.
