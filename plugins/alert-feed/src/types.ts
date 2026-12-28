// one alert instance, under Grafana's fingerprint, from the start the alert fired with
export interface AlertEpisode {
  readonly alertname: string;
  readonly fingerprint: string;
  readonly startsAt: string;
}
