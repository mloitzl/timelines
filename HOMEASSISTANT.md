# Homeassistant Configs

## REST command

```yaml
rest_command:
  ingest_dehumidifier_event:
    url: "http://werkstatt:4000/graphql"
    method: POST
    headers:
      Content-Type: "application/json"
    payload: >
      {
        "query": "mutation Mutation($eventType: String!, $payload: JSON) {  ingestEvent(eventType: $eventType, payload: $payload) {    id    eventType    timestamp    payload  }}",
        "variables": {
          "eventType": "{{ eventtype }}",
          "payload": {{ payload | tojson }}
        }
      }
```

## Ingest Shelly Switch Event

```yaml
alias: Ingest Shelly Switch Event
triggers:
  - entity_id:
      - switch.basement_shelly1pmg4_ccba97eb26d8
    trigger: state
actions:
  - data:
      eventtype: DEHUMIDIFIER
      payload:
        entity_id: "{{ trigger.entity_id if trigger.entity_id is defined else null }}"
        from_state: >-
          {{ trigger.from_state.state if trigger.from_state is defined else null
          }}
        to_state: "{{ trigger.to_state.state if trigger.to_state is defined else null }}"
        from_last_changed: >-
          {{ trigger.from_state.last_changed.isoformat() if trigger.from_state
          is defined and trigger.from_state.last_changed is defined else null }}
        to_last_changed: >-
          {{ trigger.to_state.last_changed.isoformat() if trigger.to_state is
          defined and trigger.to_state.last_changed is defined else null }}
        from_attributes: >-
          {{ trigger.from_state.attributes if trigger.from_state is defined else
          {} }}
        to_attributes: >-
          {{ trigger.to_state.attributes if trigger.to_state is defined else {}
          }}
        energy_reading: "{{ states('sensor.shelly1pmg4_ccba97eb26d8_energy') }}"
        energy_unit: >-
          {{ state_attr('sensor.shelly1pmg4_ccba97eb26d8_energy',
          'unit_of_measurement') }}
        humidity_reading: "{{ states('sensor.atc_3d2f_humidity') }}"
        humidity_unit: "{{ state_attr('sensor.atc_3d2f_humidity', 'unit_of_measurement') }}"
        temperature_reading: "{{ states('sensor.atc_3d2f_temperature') }}"
        temperature_unit: "{{ state_attr('sensor.atc_3d2f_temperature', 'unit_of_measurement') }}"
    action: rest_command.ingest_dehumidifier_event
```

sensor.atc_3d2f_humidity
sensor.atc_3d2f_temperature

## Dehumidifier automation

```yaml
alias: Dehumidifier Control by Humidity
description: Turns Shelly-powered dehumidifier on/off depending on humidity threshold
triggers:
  - entity_id: sensor.atc_3d2f_humidity
    trigger: state
actions:
  - choose:
      - conditions:
          - condition: template
            value_template: |
              {{ states('sensor.atc_3d2f_humidity') | float >
                 states('input_number.humidity_threshold') | float }}
        sequence:
          - action: switch.turn_on
            data: {}
            target:
              entity_id: switch.basement_shelly1pmg4_ccba97eb26d8
          - wait_for_trigger:
              - value_template: |
                  {{ states('sensor.atc_3d2f_humidity') | float <
                     (states('input_number.humidity_threshold') | float * 0.95) }}
                trigger: template
            timeout: "12:00:00"
          - action: switch.turn_off
            data: {}
            target:
              entity_id: switch.basement_shelly1pmg4_ccba97eb26d8
    default: []
mode: restart
```

## Deactivate Dehumidifier automation

```yaml
alias: Entfeuchter deaktivieren/aktivieren
description: >-
  Toggle automation on/off with button - first press disables for 1h, second
  press re-enables immediately
triggers:
  - trigger: state
    entity_id: event.basement_shelly1pmg4_ccba97eb26d8_input
conditions:
  - condition: template
    value_template: "{{ trigger.to_state.attributes.event_type == 'single_push' }}"
actions:
  - choose:
      - conditions:
          - condition: state
            entity_id: automation.dehumidifier_control_by_humidity
            state: "on"
        sequence:
          - device_id: 4e28b102c6aa05bcd16ed2d8cbee2f33
            domain: mobile_app
            type: notify
            message: Entfeuchter deaktiviert für 1 Stunde
          - entity_id: automation.dehumidifier_control_by_humidity
            action: automation.turn_off
          - action: switch.turn_off
            data: {}
            target:
              entity_id: switch.shelly1pmg4_ccba97eb26d8
          - delay: "01:00:00"
          - entity_id: automation.dehumidifier_control_by_humidity
            action: automation.turn_on
          - device_id: 4e28b102c6aa05bcd16ed2d8cbee2f33
            domain: mobile_app
            type: notify
            message: Entfeuchter automatisch aktiviert
      - conditions:
          - condition: state
            entity_id: automation.dehumidifier_control_by_humidity
            state: "off"
        sequence:
          - entity_id: automation.dehumidifier_control_by_humidity
            action: automation.turn_on
          - action: switch.turn_off
            data: {}
            target:
              entity_id: switch.shelly1pmg4_ccba97eb26d8
          - device_id: 4e28b102c6aa05bcd16ed2d8cbee2f33
            domain: mobile_app
            type: notify
            message: Entfeuchter manuell aktiviert
    default: []
mode: restart
```

## Ingest Dehumidifier Automation State Changes

```yaml
alias: Ingest Dehumidifier Automation State Event
description: ""
mode: queued
triggers:
  - entity_id: automation.dehumidifier_control_by_humidity
    to: "on"
    id: automation_enabled
    trigger: state
  - entity_id: automation.dehumidifier_control_by_humidity
    to: "off"
    id: automation_disabled
    trigger: state
actions:
  - data:
      eventtype: DEHUMIDIFIER_AUTOMATION
      payload:
        entity_id: "{{ trigger.entity_id }}"
        from_state: "{{ trigger.from_state.state }}"
        to_state: "{{ trigger.to_state.state }}"
        from_last_changed: "{{ trigger.from_state.last_changed.isoformat() }}"
        to_last_changed: "{{ trigger.to_state.last_changed.isoformat() }}"
        trigger_id: "{{ trigger.id }}"
        automation_name: Dehumidifier Control by Humidity
    action: rest_command.ingest_dehumidifier_event
```
