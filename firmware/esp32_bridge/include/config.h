/*
  ESP32 Bridge Configuration
  Edit WiFi credentials and MQTT settings here
*/

#ifndef CONFIG_H
#define CONFIG_H

// ===== WiFi Credentials (HARDCODED) =====
#define WIFI_SSID       "GIPUL"
#define WIFI_PASSWORD   "123456788"

// ===== MQTT Broker (HiveMQ Public - no auth) =====
#define MQTT_BROKER     "broker.hivemq.com"
#define MQTT_PORT       1883
#define MQTT_USER       ""      // empty for public broker
#define MQTT_PASS       ""      // empty for public broker

// ===== MQTT Topics =====
#define TOPIC_SENSOR    "ses/sensor"      // Uplink: ATmega32 -> Web
#define TOPIC_CMD       "ses/cmd"         // Downlink: Web -> ATmega32 (future fan/lamp)
#define TOPIC_STATUS    "ses/status"      // Bridge status (online/offline)

// ===== Client ID (unique per device) =====
#define MQTT_CLIENT_ID  "ses-bridge-"  // + MAC suffix added in code

// ===== UART to ATmega32 =====
#define UART_BAUD       9600
#define UART_RX_PIN     16   // ESP32 GPIO16 (RX2) <- ATmega32 TX
#define UART_TX_PIN     17   // ESP32 GPIO17 (TX2) -> ATmega32 RX

// ===== Timing =====
#define WIFI_RETRY_MS       10000
#define MQTT_RETRY_MS       5000
#define STATUS_PUBLISH_MS   30000
#define UART_TIMEOUT_MS     1000

// ===== Debug =====
#define DEBUG_SERIAL        true

#endif // CONFIG_H