/*
  ATmega32 Firmware - Sensor Reader + UART Bridge + SSD1306 Display
  Reads: DHT22 (temp + hum), LM35 (analog temp)
  Sends JSON via UART (9600 baud) to ESP32 every 3s
  Displays on SSD1306 128x32 I2C
*/

#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>

// ===== Pin Definitions =====
#define DHT_PIN       2       // DHT22 data pin (PD2/INT0)
#define LM35_PIN      A0      // LM35 analog pin (PA0/ADC0)
#define OLED_SDA      A4      // I2C SDA (PC4/ADC4)
#define OLED_SCL      A5      // I2C SCL (PC5/ADC5)

// ===== Display Config =====
#define SCREEN_WIDTH  128
#define SCREEN_HEIGHT 32
#define OLED_ADDR     0x3C
#define OLED_RESET    -1

// ===== Timing =====
#define SEND_INTERVAL_MS  3000
#define DHT_READ_INTERVAL 2000

// ===== Objects =====
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);
DHT dht(DHT_PIN, DHT22);

// ===== Variables =====
float t_dht = 0, h_dht = 0, t_lm = 0;
uint32_t lastSend = 0, lastDhtRead = 0;
bool dhtOk = false;

// ===== Helper: Read LM35 (10mV/°C, 5V ref, 10-bit ADC) =====
float readLM35() {
    // Average 8 samples for stability
    uint32_t sum = 0;
    for (uint8_t i = 0; i < 8; i++) {
        sum += analogRead(LM35_PIN);
        delay(2);
    }
    float avg = sum / 8.0;
    float voltage = (avg / 1023.0) * 5.0;   // 5V reference
    return voltage * 100.0;                  // 10mV/°C
}

// ===== Helper: Send JSON via UART =====
void sendSensorData() {
    // JSON format: {"t_lm":27.5,"t_dht":28.1,"hum":64}
    Serial.print("{\"t_lm\":");
    Serial.print(t_lm, 1);
    Serial.print(",\"t_dht\":");
    Serial.print(t_dht, 1);
    Serial.print(",\"hum\":");
    Serial.print((int)h_dht);
    Serial.println("}");
}

// ===== Helper: Update OLED Display =====
void updateDisplay() {
    display.clearDisplay();
    display.setTextSize(1);
    display.setTextColor(SSD1306_WHITE);
    display.setCursor(0, 0);

    // Line 1: LM35 temp
    display.print("LM35: ");
    display.print(t_lm, 1);
    display.print(" C");

    // Line 2: DHT22 temp
    display.setCursor(0, 10);
    display.print("DHT22: ");
    display.print(t_dht, 1);
    display.print(" C");

    // Line 3: Humidity
    display.setCursor(0, 20);
    display.print("Hum: ");
    display.print((int)h_dht);
    display.print(" %");

    // Line 4: Status
    display.setCursor(0, 30);
    display.print(dhtOk ? "DHT OK" : "DHT ERR");
    display.print("  UART TX");

    display.display();
}

void setup() {
    // UART to ESP32 at 9600 baud
    Serial.begin(9600);

    // I2C for OLED
    Wire.begin();
    Wire.setClock(400000);

    // Init OLED
    if (!display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDR)) {
        // OLED init failed - continue without display
    }
    display.clearDisplay();
    display.display();

    // Init DHT22
    dht.begin();

    // Show boot screen
    display.clearDisplay();
    display.setTextSize(1);
    display.setTextColor(SSD1306_WHITE);
    display.setCursor(0, 0);
    display.println("Smart Env System");
    display.println("ATmega32 Boot...");
    display.println("DHT22 + LM35");
    display.println("UART 9600 -> ESP32");
    display.display();
    delay(1500);
}

void loop() {
    uint32_t now = millis();

    // Read DHT22 every 2s (sensor needs time)
    if (now - lastDhtRead >= DHT_READ_INTERVAL) {
        lastDhtRead = now;
        float h = dht.readHumidity();
        float t = dht.readTemperature();

        if (!isnan(h) && !isnan(t)) {
            h_dht = h;
            t_dht = t;
            dhtOk = true;
        } else {
            dhtOk = false;
        }
    }

    // Read LM35 every loop (fast)
    t_lm = readLM35();

    // Send JSON via UART every 3s
    if (now - lastSend >= SEND_INTERVAL_MS) {
        lastSend = now;
        sendSensorData();
    }

    // Update display
    updateDisplay();

    // Small delay to not hog CPU
    delay(50);
}