# RL Лаборатория

[Сделать ход на GPU](https://matveyvarfolomeeev.github.io/gpu-routing-lab/#lab) · [Три автомата](https://matveyvarfolomeeev.github.io/gpu-routing-lab/#bandit) · [Тропа у обрыва](https://matveyvarfolomeeev.github.io/gpu-routing-lab/#grid)

Сначала вы принимаете решение. Затем лаборатория воспроизводит тот же момент для каждой политики и показывает её выбор, причины и результат. В первых шести GPU-раундах игра загружает наблюдение до выбора и рассчитанные из чекпойнтов последствия после него. Новые потоки и обучение работают на CPU посетителя через WebAssembly.
