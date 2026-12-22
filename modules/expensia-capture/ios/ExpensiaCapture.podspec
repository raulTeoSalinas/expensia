Pod::Spec.new do |s|
  s.name           = 'ExpensiaCapture'
  s.version        = '1.0.0'
  s.summary        = 'Apple Pay payment capture: App Group storage and Live Activity hooks'
  s.author         = ''
  s.homepage       = 'https://github.com/raulTeoSalinas/expensia'
  s.license        = { :type => 'MIT' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
end
