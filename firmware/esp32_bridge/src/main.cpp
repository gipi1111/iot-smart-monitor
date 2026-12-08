/*
  ESP32 Bridge Firmware - UART (ATmega32) <-> MQTT (Web Dashboard)
  Reads JSON from ATmega32 via UART (9600 baud), publishes to MQTT
  Subscribes to command topic for future fan/lamp control
*/

#include <Arduino.h>
#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include "config.h"

// ===== Objects =====
WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);
HardwareSerial uart(2);  // UART2 on GPIO16/17

// ===== Variables =====
uint32_t lastWifiRetry = 0;
uint32_t lastMqttRetry = 0;
uint32_t lastStatusPub = 0;
uint32_t lastUartByte = 0;
String uartBuffer = "";
bool mqttConnected = false;
String clientId;

// ===== Forward Declaration =====
void mqttCallback(char* topic, byte* payload, unsigned int length);
void publishStatus(const char* status);
void processUartLine(const String& line);

void setup() {
    // Debug serial
    Serial.begin(115200);
    delay(100);
    if (DEBUG_SERIAL) {
        Serial.println("\n=== ESP32 Bridge Boot ===");
        Serial.printf("SSID: %s\n", WIFI_SSID);
        Serial.printf("MQTT: %s:%d\n", MQTT_BROKER, MQTT_PORT);
    }

    // Unique client ID from MAC
    uint64_t mac = ESP.getEfuseMac();
    clientId = String(MQTT_CLIENT_ID) + String((uint32_t)(mac >> 32), HEX) + String((uint32_t)mac, HEX);

    // UART to ATmega32
    uart.begin(UART_BAUD, SERIAL_8N1, UART_RX_PIN, UART_TX_PIN);
    if (DEBUG_SERIAL) {
        Serial.printf("UART2: %d baud, RX=%d, TX=%d\n", UART_BAUD, UART_RX_PIN, UART_TX_PIN);
    }

    // MQTT setup
    mqtt.setServer(MQTT_BROKER, MQTT_PORT);
    mqtt.setCallback(mqttCallback);
    mqtt.setBufferSize(512);

    // Connect WiFi
    connectWiFi();
}

void loop() {
    uint32_t now = millis();

    // ---- WiFi maintenance ----
    if (WiFi.status() != WL_CONNECTED) {
        if (now - lastWifiRetry >= WIFI_RETRY_MS) {
            lastWifiRetry = now;
            connectWiFi();
        }
    }

    // ---- MQTT maintenance ----
    if (WiFi.status() == WL_CONNECTED) {
        if (!mqtt.connected()) {
            if (now - lastMqttRetry >= MQTT_RETRY_MS) {
                lastMqttRetry = now;
                connectMqtt();
            }
        } else {
            mqtt.loop();

            // Periodic status publish
            if (now - lastStatusPub >= STATUS_PUBLISH_MS) {
                lastStatusPub = now;
                publishStatus("online");
            }
        }
    }

    // ---- UART processing ----
    while (uart.available()) {
        char c = uart.read();
        lastUartByte = now;

        if (c == '\n' || c == '\r') {
            if (uartBuffer.length() > 0) {
                processUartLine(uartBuffer);
                uartBuffer = "";
            }
        } else {
            uartBuffer += c;
            // Prevent buffer overflow
            if (uartBuffer.length() > 256) uartBuffer = "";
        }
    }

    // UART timeout - clear stale buffer
    if (uartBuffer.length() > 0 && now - lastUartByte > UART_TIMEOUT_MS) {
        uartBuffer = "";
    }

    delay(10);
}

// ===== WiFi Connection =====
void connectWiFi() {
    if (DEBUG_SERIAL) Serial.print("WiFi connecting...");
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

    uint32_t start = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
        delay(200);
        if (DEBUG_SERIAL) Serial.print(".");
    }

    if (WiFi.status() == WL_CONNECTED) {
        if (DEBUG_SERIAL) {
            Serial.println("\nWiFi connected!");
            Serial.printf("IP: %s\n", WiFi.localIP().toString().c_str());
            Serial.printf("RSSI: %d dBm\n", WiFi.RSSI());
        }
    } else {
        if (DEBUG_SERIAL) Serial.println("\nWiFi failed!");
    }
}

// ===== MQTT Connection =====
void connectMqtt() {
    if (DEBUG_SERIAL) Serial.print("MQTT connecting...");

    if (mqtt.connect(clientId.c_str(), MQTT_USER, MQTT_PASS)) {
        mqttConnected = true;
        if (DEBUG_SERIAL) Serial.println(" OK!");

        // Subscribe to command topic (for future fan/lamp)
        mqtt.subscribe(TOPIC_CMD);
        if (DEBUG_SERIAL) {
            Serial.printf("Subscribed to: %s\n", TOPIC_CMD);
        }

        // Publish online status
        publishStatus("online");
    } else {
        mqttConnected = false;
        if (DEBUG_SERIAL) {
            Serial.print(" failed, rc=");
            Serial.println(mqtt.state());
        }
    }
}

// ===== MQTT Callback (commands from web) =====
void mqttCallback(char* topic, byte* payload, unsigned int length) {
    String msg;
    for (unsigned int i = 0; i < length; i++) msg += (char)payload[i];

    if (DEBUG_SERIAL) {
        Serial.printf("MQTT RX [%s]: %s\n", topic, msg.c_str());
    }

    // Forward command to ATmega32 via UART (future use)
    // Format: {"lamp":true,"fan":false,"mode":"auto","tmax":30,"hmax":70}
    if (strcmp(topic, TOPIC_CMD) == 0) {
        uart.println(msg);  // Send to ATmega32
        if (DEBUG_SERIAL) Serial.println("Forwarded to ATmega32 via UART");
    }
}

// ===== Publish Bridge Status =====
void publishStatus(const char* status) {
    StaticJsonDocument<256> doc;
    doc["bridge"] = "esp32";
    doc["status"] = status;
    doc["wifi_rssi"] = WiFi.RSSI();
    doc["uptime_ms"] = millis();
    doc["heap_free"] = ESP.getFreeHeap();

    String out;
    serializeJson(doc, out);
    mqtt.publish(TOPIC_STATUS, out.c_str(), true);  // retained

    if (DEBUG_SERIAL) {
        Serial.printf("Status published: %s\n", out.c_str());
    }
}

// ===== Process UART Line from ATmega32 =====
void processUartLine(const String& line) {
    if (DEBUG_SERIAL) {
        Serial.printf("UART RX: %s\n", line.c_str());
    }

    // Parse JSON: {"t_lm":27.5,"t_dht":28.1,"hum":64}
    StaticJsonDocument<256> doc;
    DeserializationError err = deserializeJson(doc, line);
    if (err) {
        if (DEBUG_SERIAL) {
            Serial.printf("JSON parse error: %s\n", err.c_str());
        }
        return;
    }

    // Validate required fields
    if (!doc.containsKey("t_lm") || !doc.containsKey("t_dht") || !doc.containsKey("hum")) {
        if (DEBUG_SERIAL) Serial.println("Missing fields in JSON");
        return;
    }

    // Add metadata
    doc["bridge"] = "esp32";
    doc["wifi_rssi"] = WiFi.RSSI();
    doc["uptime_ms"] = millis();

    // Publish to MQTT
    String out;
    serializeJson(doc, out);

    if (mqtt.connected()) {
        bool ok = mqtt.publish(TOPIC_SENSOR, out.c_str());
        if (DEBUG_SERIAL) {
            Serial.printf("MQTT TX [%s]: %s\n", ok ? "OK" : "FAIL", out.c_str());
        }
    } else {
        if (DEBUG_SERIAL) Serial.println("MQTT not connected, dropping");
    }
}