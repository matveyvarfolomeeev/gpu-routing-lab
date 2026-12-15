(module
  ;; Scratch vectors in bytes: x at 0, dx at 4096, y or dy at 8192.
  ;; The host allocates room for weights and their gradients after these vectors.
  (memory (export "memory") 1)

  ;; Matrix is row-major. The row width in bytes is a multiple of 32.
  (func (export "forward") (param $w i32) (param $end i32) (param $width i32)
    (local $x i32) (local $y i32) (local $a v128) (local $b v128)
    (local.set $y (i32.const 8192))
    (loop $row
      (local.set $a (f32x4.splat (f32.const 0)))
      (local.set $b (local.get $a))
      (local.set $x (i32.const 0))
      (loop $dot
        (local.set $a (f32x4.add (local.get $a) (f32x4.mul
          (v128.load (local.get $x)) (v128.load (local.get $w)))))
        (local.set $b (f32x4.add (local.get $b) (f32x4.mul
          (v128.load offset=16 (local.get $x)) (v128.load offset=16 (local.get $w)))))
        (local.set $x (i32.add (local.get $x) (i32.const 32)))
        (local.set $w (i32.add (local.get $w) (i32.const 32)))
        (br_if $dot (i32.lt_u (local.get $x) (local.get $width))))
      (local.set $a (f32x4.add (local.get $a) (local.get $b)))
      (f32.store (local.get $y)
        (f32.add
          (f32.add (f32x4.extract_lane 0 (local.get $a)) (f32x4.extract_lane 1 (local.get $a)))
          (f32.add (f32x4.extract_lane 2 (local.get $a)) (f32x4.extract_lane 3 (local.get $a)))))
      (local.set $y (i32.add (local.get $y) (i32.const 4)))
      (br_if $row (i32.lt_u (local.get $w) (local.get $end)))))

  ;; dx += dy W, dW += dy^T x
  (func (export "backward") (param $w i32) (param $end i32) (param $width i32) (param $dw i32)
    (local $x i32) (local $y i32) (local $g v128)
    (local.set $y (i32.const 8192))
    (loop $row
      (local.set $g (v128.load32_splat (local.get $y)))
      (local.set $x (i32.const 0))
      (loop $accumulate
        (v128.store offset=4096 (local.get $x)
          (f32x4.add (v128.load offset=4096 (local.get $x))
                     (f32x4.mul (local.get $g) (v128.load (local.get $w)))))
        (v128.store (local.get $dw)
          (f32x4.add (v128.load (local.get $dw))
                     (f32x4.mul (local.get $g) (v128.load (local.get $x)))))
        (local.set $x (i32.add (local.get $x) (i32.const 16)))
        (local.set $w (i32.add (local.get $w) (i32.const 16)))
        (local.set $dw (i32.add (local.get $dw) (i32.const 16)))
        (br_if $accumulate (i32.lt_u (local.get $x) (local.get $width))))
      (local.set $y (i32.add (local.get $y) (i32.const 4)))
      (br_if $row (i32.lt_u (local.get $w) (local.get $end)))))
)
